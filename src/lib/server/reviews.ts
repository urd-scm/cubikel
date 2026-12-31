/** The reviews of a repository: what the backend knows of them, and their changes, from Urd. */

import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { Reason } from '../gen/forge/accounts/v1/accounts_pb.js';
import { State, type Review } from '../gen/forge/reviews/v1/reviews_pb.js';
import { toHex } from '../hex';
import { href } from '../paths';
import type { ReviewState, ReviewView, VersionView } from '../reviews';
import type { ChangesetView } from '../types';
import { asCaller, broken, field, refusal, refused, reviews, signedInOnly } from './accounts';
import { config } from './config';
import { bytes, changesetView, diffOf, messageOf, reading } from './pages';
import { clients, type Clients } from './urd';

/** How many reviews a page lists. */
const LISTED = 50;
/** The most changes of a review the page lists. */
const CHANGES = 100;
/** The most workspaces offered to ask for a review of. */
const WORKSPACES = 100;
/** How long the pages of a repository wait to know how many reviews are open. */
const COUNT_TIMEOUT_MS = 1000;

const STATES: Record<ReviewState, State> = {
	open: State.OPEN,
	landed: State.LANDED,
	closed: State.CLOSED
};

function reviewView(r: Review): ReviewView {
	return {
		number: r.number,
		title: r.title,
		author: r.author,
		workspace: r.workspace,
		onto: r.onto,
		state: r.state === State.LANDED ? 'landed' : r.state === State.CLOSED ? 'closed' : 'open',
		made: Number(r.made) / 1000,
		ended: r.ended === undefined ? null : Number(r.ended) / 1000,
		endedBy: r.endedBy ?? null,
		version: r.version
	};
}

/** Fails a page whose call to the backend failed: what is not there, or what is broken. */
function missing(thrown: unknown): never {
	const reason = refusal(thrown);
	if (reason === Reason.NO_REPOSITORY || reason === Reason.NO_REVIEW) {
		error(404, { message: 'There is no review here.' });
	}
	broken(thrown);
}

/**
 * How many reviews of a repository are open, for its tab. Null if it has none to show: the
 * forge has no reviews, or it can't be known now.
 */
export async function openReviews(repository: string): Promise<number | null> {
	if (config().backend === null) return null;
	try {
		const answer = await reviews().list(
			{ repository, state: State.OPEN, limit: 1 },
			{ timeoutMs: COUNT_TIMEOUT_MS }
		);
		return answer.open;
	} catch (thrown) {
		if (refusal(thrown) !== Reason.NO_REPOSITORY) {
			console.error('the reviews are not known:', thrown);
		}
		return null;
	}
}

/** The list of the reviews in a state. */
export async function reviewsPage(repo: string, query: URLSearchParams) {
	const asked = query.get('state');
	const state: ReviewState = asked === 'landed' || asked === 'closed' ? asked : 'open';
	const below = /^[1-9]\d{0,8}$/.test(query.get('below') ?? '') ? Number(query.get('below')) : 0;
	try {
		const answer = await reviews().list({
			repository: repo,
			state: STATES[state],
			below,
			limit: LISTED
		});
		return {
			kind: 'reviews' as const,
			repo,
			state,
			reviews: answer.reviews.map(reviewView),
			counts: { open: answer.open, landed: answer.landed, closed: answer.closed },
			first: below === 0,
			next: answer.more ? (answer.reviews.at(-1)?.number ?? null) : null
		};
	} catch (thrown) {
		missing(thrown);
	}
}

/** The changesets from `base`, left out, to `head`, the newest first. */
async function changesOf(c: Clients, base: string, head: string) {
	const page = await c.view.history({
		include: [bytes(head)],
		exclude: [bytes(base)],
		limit: BigInt(CHANGES)
	});
	return { changes: page.changesets.map(changesetView), more: page.rest !== undefined };
}

/** A review, at one of its versions. */
export async function reviewPage(event: RequestEvent, repo: string, number: number) {
	const query = event.url.searchParams;
	const { review, versions, closable } = await reviews()
		.show({ repository: repo, number }, asCaller(event))
		.catch(missing);
	if (!review) throw new Error('the backend gave no review');
	const asked = query.get('version');
	const version = asked === null ? versions.at(-1) : versions.find((v) => `${v.number}` === asked);
	if (!version) error(404, { message: `This review has no version ${asked}.` });
	const [base, head] = [toHex(version.base), toHex(version.head)];
	const after = query.get('after');
	const c = clients(repo);
	return reading(repo, async () => {
		const [{ changes, more }, diff, message] = await Promise.all([
			changesOf(c, base, head),
			diffOf(c, base, head, after),
			messageOf(repo, review.onto, review.message)
		]);
		return {
			kind: 'review' as const,
			repo,
			review: reviewView(review),
			message,
			versions: versions
				.map((v): VersionView => ({ number: v.number, made: Number(v.made) / 1000 }))
				.reverse(),
			shown: version.number,
			head,
			changes,
			more,
			diff,
			closable
		};
	});
}

/** The page that asks for a review: which workspace, then what to say of it. */
export async function askPage(event: RequestEvent, repo: string) {
	const me = signedInOnly(event);
	const name = event.url.searchParams.get('workspace');
	const c = clients(repo);
	return reading(repo, async () => {
		const mine = await c.repo.workspaces({ owner: me.name, limit: BigInt(WORKSPACES) });
		const workspaces = mine.workspaces
			.map((w) => ({ name: w.name, moved: Number(w.workspace?.moved ?? 0n) / 1000 }))
			.sort((a, b) => b.moved - a.moved);
		const found = mine.workspaces.find((w) => w.name === name)?.workspace;
		const chosen = name === null || !found ? null : { name, ...(await workOf(c, found)) };
		return { kind: 'ask' as const, repo, workspaces, more: mine.more, chosen };
	});
}

/** What a workspace has that the ref it goes onto does not. */
async function workOf(c: Clients, workspace: { head?: Uint8Array; onto?: string }) {
	const onto = workspace.onto ?? 'main';
	const none = { onto, changes: [] as ChangesetView[], title: '' };
	if (!workspace.head) return none;
	const { ref } = await c.repo.reference({ name: onto });
	if (!ref) return none;
	const { bases } = await c.repo.mergeBases({ a: workspace.head, b: ref.head });
	if (bases.length === 0) return none;
	const { changes } = await changesOf(c, toHex(bases[0]), toHex(workspace.head));
	// What the work set out to do is most often said by its first change.
	return { onto, changes, title: (changes.at(-1)?.summary ?? '').slice(0, 200) };
}

/** Asks for the review the form describes, and opens it. */
export async function ask(event: RequestEvent, repo: string) {
	signedInOnly(event);
	const form = await event.request.formData();
	const title = field(form, 'title');
	const message = field(form, 'message');
	let number: number;
	try {
		const answer = await reviews().ask(
			{ repository: repo, workspace: field(form, 'workspace'), title, message },
			asCaller(event)
		);
		number = answer.review?.number ?? 0;
	} catch (thrown) {
		return refused(event, 'ask', thrown, { title, message });
	}
	redirect(303, href({ repo, view: 'review', number }));
}

export async function close(event: RequestEvent, repo: string, number: number) {
	signedInOnly(event);
	try {
		await reviews().close({ repository: repo, number }, asCaller(event));
	} catch (thrown) {
		return refused(event, 'close', thrown);
	}
	redirect(303, href({ repo, view: 'review', number }));
}

export type ReviewsPage = Awaited<ReturnType<typeof reviewsPage>>;
export type ReviewPage = Awaited<ReturnType<typeof reviewPage>>;
export type AskPage = Awaited<ReturnType<typeof askPage>>;
