/** The workspaces of a repository: who works on what, and what each has of its own. */

import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { Reason } from '../gen/forge/accounts/v1/accounts_pb.js';
import { State } from '../gen/forge/reviews/v1/reviews_pb.js';
import type { WorkspaceInfo } from '../gen/urd/repo/v1/types_pb.js';
import { toHex } from '../hex';
import { href, revisionIn } from '../paths';
import type { ChangesetView } from '../types';
import { asCaller, field, refusal, refused, reviews, signedInOnly } from './accounts';
import { attachmentsOf } from './attachments';
import { config } from './config';
import { diffOf, reading } from './pages';
import { changesOf } from './reviews';
import { clients, type Clients } from './urd';

/** How many workspaces a page lists. */
const LISTED = 100;
/** How many open reviews are read to find the ones of the workspaces. */
const REVIEWS = 100;
/** How long a page waits for them. */
const REVIEWS_TIMEOUT_MS = 1000;

/** A workspace. Times are in seconds since the epoch. */
export interface WorkspaceView {
	name: string;
	owner: string | null;
	/** The ref its work goes onto, if it says one. */
	onto: string | null;
	/** Whether its head is not where its work started. */
	worked: boolean;
	/** When its head last moved; null if not known. */
	moved: number | null;
	/** Its open review. */
	review: number | null;
}

function workspaceView(
	name: string,
	workspace: WorkspaceInfo,
	open: Map<string, number>
): WorkspaceView {
	const [head, base] = [workspace.head, workspace.base].map((id) => (id ? toHex(id) : null));
	return {
		name,
		owner: workspace.owner ?? null,
		onto: workspace.onto ?? null,
		worked: head !== base,
		moved: workspace.moved === undefined ? null : Number(workspace.moved) / 1000,
		review: open.get(name) ?? null
	};
}

/** The number of the open review of each workspace; empty if they can't be known now. */
async function openByWorkspace(
	event: RequestEvent,
	repository: string
): Promise<Map<string, number>> {
	if (config().backend === null) return new Map();
	try {
		const answer = await reviews().list(
			{ repository, state: State.OPEN, limit: REVIEWS },
			{ ...asCaller(event), timeoutMs: REVIEWS_TIMEOUT_MS }
		);
		return new Map(answer.reviews.map((review) => [review.workspace, review.number]));
	} catch (thrown) {
		if (refusal(thrown) !== Reason.NO_REPOSITORY) {
			console.error('the reviews are not known:', thrown);
		}
		return new Map();
	}
}

/**
 * A page of the workspaces. The ones that fit in one page have the latest to move first; more
 * are in the order of their names, the only one the server can page through.
 */
export async function workspacesPage(event: RequestEvent, repo: string) {
	const after = event.url.searchParams.get('after');
	const c = clients(repo);
	return reading(repo, async () => {
		const [answer, open] = await Promise.all([
			c.repo.workspaces({ after: after ?? undefined, limit: BigInt(LISTED) }),
			openByWorkspace(event, repo)
		]);
		// One without a changeset has nothing to show, as the one each repository is made with.
		const workspaces = answer.workspaces.flatMap(({ name, workspace }) =>
			workspace?.head ? [workspaceView(name, workspace, open)] : []
		);
		const next = answer.more ? (answer.workspaces.at(-1)?.name ?? null) : null;
		const byTime = after === null && next === null;
		if (byTime) workspaces.sort((a, b) => (b.moved ?? 0) - (a.moved ?? 0));
		return { kind: 'workspaces' as const, repo, workspaces, byTime, after, next };
	});
}

/** Where the work of a workspace starts: where it left the ref it goes onto. */
export async function startOf(
	c: Clients,
	workspace: Pick<WorkspaceInfo, 'head' | 'base' | 'onto'>
): Promise<{ onto: string; base: Uint8Array | null }> {
	const onto = workspace.onto ?? 'main';
	const none = { onto, base: workspace.base ?? null };
	if (!workspace.head) return none;
	const { ref } = await c.repo.reference({ name: onto });
	if (!ref) return none;
	const { bases } = await c.repo.mergeBases({ a: workspace.head, b: ref.head });
	return bases.length === 0 ? none : { onto, base: bases[0] };
}

/** A workspace: its changes, and what they change together. */
export async function workspacePage(event: RequestEvent, repo: string, name: string) {
	const c = clients(repo, name);
	return reading(repo, async () => {
		const [{ workspace }, open] = await Promise.all([
			c.repo.workspaceInfo({ name }),
			openByWorkspace(event, repo)
		]);
		if (!workspace?.head) error(404, { message: `There is no workspace ${name} in ${repo}.` });
		const head = toHex(workspace.head);
		const { onto, base } = await startOf(c, workspace);
		const from = base === null ? null : toHex(base);
		const nothing = { changes: [] as ChangesetView[], more: false };
		const [{ changes, more }, diff, attachments] = await Promise.all([
			from === null || from === head ? nothing : changesOf(c, from, head),
			from === null || from === head
				? null
				: diffOf(c, from, head, event.url.searchParams.get('after')),
			attachmentsOf(c, repo, head, { case: 'workspace', value: name })
		]);
		const view = workspaceView(name, workspace, open);
		return {
			kind: 'workspace' as const,
			repo,
			workspace: { ...view, onto },
			/** The revision the links to its files name. */
			rev: revisionIn(name, head),
			changes,
			more,
			diff,
			attachments,
			/** The version a form that deletes it was shown for. */
			version: String(workspace.version),
			/** Whether the reader may delete it. */
			mine: event.locals.account !== null && event.locals.account.name === view.owner,
			/** Whether the reader may ask for its review. */
			askable:
				view.review === null &&
				changes.length > 0 &&
				event.locals.account !== null &&
				event.locals.account.name === view.owner
		};
	});
}

/** Deletes a workspace as the form showed it, in the name of who is signed in. */
export async function deleteWorkspace(event: RequestEvent, repo: string, name: string) {
	signedInOnly(event);
	const version = field(await event.request.formData(), 'version');
	if (!/^\d{1,19}$/.test(version)) error(400, { message: 'This form names no version.' });
	try {
		await reviews().deleteWorkspace(
			{ repository: repo, workspace: name, version: BigInt(version) },
			asCaller(event)
		);
	} catch (thrown) {
		return refused(event, 'delete', thrown);
	}
	redirect(303, href({ repo, view: 'workspaces' }));
}

export type WorkspacesPage = Awaited<ReturnType<typeof workspacesPage>>;
export type WorkspacePage = Awaited<ReturnType<typeof workspacePage>>;
