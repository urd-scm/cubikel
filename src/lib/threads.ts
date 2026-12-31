/** The threads of a review, and where each shows on its page. */

import type { Problem } from './server/accounts';
import type { FileDiffView } from './types';

/** Which line of a file a thread is on, as the page writes it: `b3` before, `a3` after. */
export type LineKey = `${'a' | 'b'}${number}`;

export interface CommentView {
	number: number;
	author: string;
	/** Safe HTML. */
	html: string;
	/** In seconds since the epoch. */
	made: number;
}

export interface PlaceView {
	version: number;
	path: string;
	before: boolean;
	line: number;
}

export interface ThreadView {
	/** The number of its first comment. */
	number: number;
	/** The line it is on; null for the review as a whole. */
	place: PlaceView | null;
	/** The text of that line. */
	quote: string;
	comments: CommentView[];
	/** Who resolved it; null if it isn't. */
	resolvedBy: string | null;
	/** Whether the reader may say it is resolved, or isn't. */
	resolvable: boolean;
}

/** The threads of each line of each file, by the anchor of the file. */
export type Placed = Record<string, Record<LineKey, ThreadView[]>>;

/** What is said of the lines of a diff, and how to say more. */
export interface Talk {
	placed: Placed;
	now: number;
	signedIn: boolean;
	/** The address a form is sent to, for the name of an action. */
	act: (action: string) => string;
	/** The page with the form that starts a thread under a line. */
	write: (anchor: string, line: LineKey) => string;
	/** The line the form is under. */
	writing: { anchor: string; line: LineKey } | null;
	/** The version of the review the lines are of. */
	version: number;
	/** The page without the form. */
	self: string;
	problem: Problem | null;
}

export const lineKey = (before: boolean, line: number): LineKey => `${before ? 'b' : 'a'}${line}`;

/** Reads what `lineKey` writes. */
export function readLineKey(text: string): { before: boolean; line: number } | null {
	const read = /^([ab])([1-9]\d{0,8})$/.exec(text);
	return read ? { before: read[1] === 'b', line: Number(read[2]) } : null;
}

/** The anchor of a comment. A heading of someone's text never has a dot in its own. */
export const anchorOfComment = (number: number) => `comment.${number}`;

/** The path of one side of a file: it had another before it was moved. */
export const sidePath = (file: FileDiffView, before: boolean) =>
	before ? (file.fromPath ?? file.path) : file.path;

/**
 * Puts each thread under its line, if the page shows that line with the very text the thread
 * was started on. `same` says whether the file of a thread, at the version it was started
 * on, has the contents this page shows. The others are given back: a thread is never shown on
 * a line it isn't about, and never lost.
 */
export function placeThreads(
	threads: ThreadView[],
	files: FileDiffView[],
	same: (place: PlaceView, content: string) => boolean
): { placed: Placed; others: ThreadView[] } {
	const placed: Placed = {};
	const others: ThreadView[] = [];
	for (const thread of threads) {
		const { place } = thread;
		const file = place && fileOf(files, place);
		if (place && file && same(place, (place.before ? file.before : file.after)?.content ?? '')) {
			const key = lineKey(place.before, place.line);
			const lines = (placed[file.anchor] ??= {});
			(lines[key] ??= []).push(thread);
		} else {
			others.push(thread);
		}
	}
	return { placed, others };
}

/** The file whose shown lines have the line of a place. */
function fileOf(files: FileDiffView[], place: PlaceView): FileDiffView | undefined {
	return files.find(
		(file) =>
			sidePath(file, place.before) === place.path &&
			file.hunks.some((hunk) =>
				hunk.lines.some((line) => (place.before ? line.before : line.after) === place.line)
			)
	);
}
