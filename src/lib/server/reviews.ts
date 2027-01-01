/** The reviews of a repository: what the backend knows of them, and their changes, from Urd. */

import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { Reason } from '../gen/forge/accounts/v1/accounts_pb.js';
import {
	State,
	type LandingResponse,
	type Review,
	type Thread,
	type Vouch,
	type Version
} from '../gen/forge/reviews/v1/reviews_pb.js';
import type { WorkspaceInfo } from '../gen/urd/repo/v1/types_pb.js';
import { toHex } from '../hex';
import type { LandingView, VouchView } from '../landing';
import { href, revisionIn } from '../paths';
import type { ReviewState, ReviewView, VersionView } from '../reviews';
import type { ChangesetView } from '../types';
import {
	anchorOfComment,
	placeThreads,
	readLineKey,
	type CommentView,
	type LineKey,
	type PlaceView,
	type ThreadView
} from '../threads';
import {
	asCaller,
	broken,
	field,
	refusal,
	refused,
	reviews,
	signedInOnly,
	type Problem
} from './accounts';
import { attachmentsOf } from './attachments';
import { config } from './config';
import { bytes, changesetView, diffOf, messageOf, reading } from './pages';
import { clients, type Clients } from './urd';
import { startOf } from './workspaces';

/** How many reviews a page lists. */
const LISTED = 50;
/** The most changes of a review the page lists. */
const CHANGES = 100;
/** The most workspaces offered to ask for a review of. */
const WORKSPACES = 100;
/** How long the pages of a repository wait to know how many reviews are open. */
const COUNT_TIMEOUT_MS = 1000;
/** The longest a land may take: it may merge files, and wait for others who land. */
const LAND_TIMEOUT_MS = 30_000;
/** The most files of older versions compared to the ones shown, to keep threads on their lines. */
const COMPARED = 100;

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
		version: r.version,
		openThreads: r.openThreads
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
export async function openReviews(event: RequestEvent, repository: string): Promise<number | null> {
	if (config().backend === null) return null;
	try {
		const answer = await reviews().list(
			{ repository, state: State.OPEN, limit: 1 },
			{ ...asCaller(event), timeoutMs: COUNT_TIMEOUT_MS }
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
export async function reviewsPage(event: RequestEvent, repo: string) {
	const query = event.url.searchParams;
	const asked = query.get('state');
	const state: ReviewState = asked === 'landed' || asked === 'closed' ? asked : 'open';
	const below = /^[1-9]\d{0,8}$/.test(query.get('below') ?? '') ? Number(query.get('below')) : 0;
	try {
		const answer = await reviews().list(
			{ repository: repo, state: STATES[state], below, limit: LISTED },
			asCaller(event)
		);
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
export async function changesOf(c: Clients, base: string, head: string) {
	const page = await c.view.history({
		include: [bytes(head)],
		exclude: [bytes(base)],
		limit: BigInt(CHANGES)
	});
	return {
		changes: page.changesets.map((of) => changesetView(of, c.workspace)),
		more: page.rest !== undefined
	};
}

async function threadView(repo: string, onto: string, thread: Thread): Promise<ThreadView> {
	const { place } = thread;
	return {
		number: thread.number,
		place: place
			? { version: place.version, path: place.path, before: place.before, line: place.line }
			: null,
		quote: thread.quote,
		comments: await Promise.all(
			thread.comments.map(async (comment): Promise<CommentView> => ({
				number: comment.number,
				author: comment.author,
				html: await messageOf(repo, onto, comment.text),
				made: Number(comment.made) / 1000
			}))
		),
		resolvedBy: thread.resolvedBy ?? null,
		resolvable: thread.resolvable
	};
}

const vouchView = (of: Vouch): VouchView => ({
	by: of.by,
	model: of.model ?? null,
	made: Number(of.made) / 1000,
	discounted: of.discounted ?? null,
	kind: of.kind
});

/** What the review needs, with what each change says of itself. */
function landingView(answer: LandingResponse, changes: ChangesetView[]): LandingView {
	const read = new Map(changes.map((change) => [change.id, change]));
	return {
		version: answer.version,
		changes: answer.changes
			.map((change) => ({
				id: toHex(change.id),
				rev: read.get(toHex(change.id))?.rev ?? toHex(change.id),
				summary: read.get(toHex(change.id))?.summary ?? '',
				needed: change.needed,
				counted: change.counted,
				approvals: change.approvals.map(vouchView),
				approved: change.approved
			}))
			.reverse(),
		more: answer.more,
		tested: answer.tested ?? null,
		checks: answer.checks.map(vouchView),
		squash: answer.squash,
		approvable: answer.approvable,
		landable: answer.landable
	};
}

/** The side of a version a place is of, as one text. */
const sideOf = (place: PlaceView) => `${place.version} ${place.before} ${place.path}`;

/**
 * The contents of the files threads were started on, at the versions they were: where the
 * page shows the same contents, their lines are the same.
 */
async function contentsOf(c: Clients, threads: ThreadView[], versions: Version[]) {
	const places = new Map<string, PlaceView>();
	for (const { place } of threads) {
		if (place && places.size < COMPARED) places.set(sideOf(place), place);
	}
	const read = [...places].map(async ([side, place]): Promise<[string, string]> => {
		const version = versions.find((v) => v.number === place.version);
		if (!version) return [side, ''];
		const at = place.before ? version.base : version.head;
		const { entry } = await c.repo.entry({ at, path: place.path });
		return [side, entry ? toHex(entry.id) : ''];
	});
	return new Map(await Promise.all(read));
}

/** The line a form is asked for under. */
function writingAt(query: URLSearchParams) {
	const [anchor, line] = [query.get('in'), query.get('on')];
	if (anchor === null || line === null || readLineKey(line) === null) return null;
	return { anchor, line: line as LineKey };
}

/** A review, at one of its versions. */
export async function reviewPage(event: RequestEvent, repo: string, number: number) {
	const query = event.url.searchParams;
	const which = { repository: repo, number };
	const [{ review, versions, closable }, said, needs] = await Promise.all([
		reviews().show(which, asCaller(event)),
		reviews().threads(which, asCaller(event)),
		reviews().landing(which, asCaller(event))
	]).catch(missing);
	if (!review) throw new Error('the backend gave no review');
	const asked = query.get('version');
	const version = asked === null ? versions.at(-1) : versions.find((v) => `${v.number}` === asked);
	if (!version) error(404, { message: `This review has no version ${asked}.` });
	const [base, head] = [toHex(version.base), toHex(version.head)];
	const after = query.get('after');
	const c = clients(repo, review.workspace);
	return reading(repo, async () => {
		const [{ changes, more }, diff, message, threads] = await Promise.all([
			changesOf(c, base, head),
			diffOf(c, base, head, after),
			messageOf(repo, review.onto, review.message),
			Promise.all(said.threads.map((thread) => threadView(repo, review.onto, thread)))
		]);
		// The plans go from the workspace to its first change when it lands.
		const open = review.state === State.OPEN;
		const first = more ? null : (changes.at(-1)?.change ?? null);
		const [contents, { workspace }, attachments] = await Promise.all([
			contentsOf(c, threads, versions),
			c.repo.workspaceInfo({ name: review.workspace }),
			open
				? attachmentsOf(c, repo, head, { case: 'workspace', value: review.workspace })
				: first === null
					? []
					: attachmentsOf(c, repo, head, { case: 'change', value: bytes(first) })
		]);
		const { placed, others } = placeThreads(threads, diff.files, (place, content) => {
			const was = contents.get(sideOf(place)) ?? '';
			return was !== '' && was === content;
		});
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
			/** The revision the links to its files name. */
			rev: revisionIn(c.workspace, head),
			changes,
			more,
			diff,
			attachments,
			/** Whether its workspace is still there. */
			workspaceThere: workspace !== undefined,
			placed,
			others,
			writing: writingAt(query),
			signedIn: event.locals.account !== null,
			closable,
			// Of what is shown, or not at all: the work may have moved between two calls.
			landing:
				review.state === State.OPEN && needs.version === version.number && needs.changes.length > 0
					? landingView(needs, changes)
					: null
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
		const chosen =
			name === null || !found ? null : { name, ...(await workOf(clients(repo, name), found)) };
		return { kind: 'ask' as const, repo, workspaces, more: mine.more, chosen };
	});
}

/** What a workspace has that the ref it goes onto does not. */
async function workOf(c: Clients, workspace: WorkspaceInfo) {
	const { onto, base } = await startOf(c, workspace);
	if (!workspace.head || !base) return { onto, changes: [] as ChangesetView[], title: '' };
	const { changes } = await changesOf(c, toHex(base), toHex(workspace.head));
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

/** The page of a review a form was sent from: at the same version, and the same files. */
function pageOf(event: RequestEvent, repo: string, number: number, comment: number) {
	const query = new URLSearchParams();
	for (const name of ['version', 'after']) {
		const value = event.url.searchParams.get(name);
		if (value !== null) query.set(name, value);
	}
	const asked = query.size > 0 ? `?${query}` : '';
	return `${href({ repo, view: 'review', number })}${asked}#${anchorOfComment(comment)}`;
}

/** Starts a thread, on the line the form names or on the review as a whole. */
export async function comment(event: RequestEvent, repo: string, number: number) {
	signedInOnly(event);
	const form = await event.request.formData();
	const [text, line, path] = [field(form, 'text'), field(form, 'line'), field(form, 'path')];
	const read = readLineKey(line);
	if (line !== '' && read === null) error(400, { message: 'This form names no line.' });
	const version = Number(field(form, 'version'));
	if (read && !(Number.isInteger(version) && version > 0 && version < 2 ** 31)) {
		error(400, { message: 'This form names no version.' });
	}
	let made: number;
	try {
		const place = read ? { version, path, ...read } : undefined;
		const answer = await reviews().comment(
			{ repository: repo, number, place, text },
			asCaller(event)
		);
		made = answer.comment;
	} catch (thrown) {
		return refused(event, 'comment', thrown, { text, line });
	}
	redirect(303, pageOf(event, repo, number, made));
}

/** The thread a form names. */
function threadOf(form: FormData): number {
	const thread = field(form, 'thread');
	if (!/^[1-9]\d{0,8}$/.test(thread)) error(400, { message: 'This form names no thread.' });
	return Number(thread);
}

export async function answer(event: RequestEvent, repo: string, number: number) {
	signedInOnly(event);
	const form = await event.request.formData();
	const [text, thread] = [field(form, 'text'), threadOf(form)];
	let made: number;
	try {
		const said = await reviews().answer(
			{ repository: repo, number, thread, text },
			asCaller(event)
		);
		made = said.comment;
	} catch (thrown) {
		return refused(event, 'answer', thrown, { text, thread: `${thread}` });
	}
	redirect(303, pageOf(event, repo, number, made));
}

export async function resolve(event: RequestEvent, repo: string, number: number) {
	signedInOnly(event);
	const form = await event.request.formData();
	const thread = threadOf(form);
	const resolved = field(form, 'resolved') === 'yes';
	try {
		await reviews().resolve({ repository: repo, number, thread, resolved }, asCaller(event));
	} catch (thrown) {
		return refused(event, 'resolve', thrown);
	}
	redirect(303, pageOf(event, repo, number, thread));
}

/** The version a form was filled for. */
function versionOf(form: FormData): number {
	const version = field(form, 'version');
	if (!/^[1-9]\d{0,8}$/.test(version)) error(400, { message: 'This form names no version.' });
	return Number(version);
}

/** Approves the changes ticked, in the name of who is signed in. */
export async function approve(event: RequestEvent, repo: string, number: number) {
	signedInOnly(event);
	const form = await event.request.formData();
	const changes = form.getAll('change').map((id) => bytes(typeof id === 'string' ? id : ''));
	try {
		await reviews().approve(
			{ repository: repo, number, version: versionOf(form), changes },
			asCaller(event)
		);
	} catch (thrown) {
		return refused(event, 'approve', thrown);
	}
	redirect(303, `${href({ repo, view: 'review', number })}#to-land`);
}

export async function withdraw(event: RequestEvent, repo: string, number: number) {
	signedInOnly(event);
	const form = await event.request.formData();
	const change = bytes(field(form, 'withdrawn'));
	try {
		await reviews().withdraw(
			{ repository: repo, number, version: versionOf(form), change },
			asCaller(event)
		);
	} catch (thrown) {
		return refused(event, 'withdraw', thrown);
	}
	redirect(303, `${href({ repo, view: 'review', number })}#to-land`);
}

/** Lands the version the form names, in the name of who is signed in. */
export async function land(event: RequestEvent, repo: string, number: number) {
	signedInOnly(event);
	const form = await event.request.formData();
	const version = versionOf(form);
	const deleteWorkspace = form.has('delete-workspace');
	let undone: string | undefined;
	try {
		({ undone } = await reviews().land(
			{ repository: repo, number, version, deleteWorkspace },
			{ ...asCaller(event), timeoutMs: LAND_TIMEOUT_MS }
		));
	} catch (thrown) {
		return refused(event, 'land', thrown);
	}
	if (undone !== undefined) {
		const problem: Problem = { form: 'land', field: null, message: undone, typed: {} };
		return { problem };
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
