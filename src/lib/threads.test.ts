import { describe, expect, it } from 'vitest';
import { lineKey, placeThreads, readLineKey, type PlaceView, type ThreadView } from './threads';
import type { DiffLineView, FileDiffView } from './types';

const line = (before: number | null, after: number | null) =>
	({ before, after, kind: 'unchanged', text: '', html: null }) as unknown as DiffLineView;

const file = (path: string, more: Partial<FileDiffView> = {}): FileDiffView => ({
	path,
	anchor: `f-${path}`,
	label: '',
	change: 'modified',
	fromPath: null,
	before: { content: 'old', size: 1, kind: 'file' },
	after: { content: 'new', size: 1, kind: 'file' },
	omitted: null,
	onNextPage: false,
	hunks: [{ header: '', lines: [line(1, 1), line(2, null), line(null, 2)] }],
	added: 1,
	removed: 1,
	...more
});

const thread = (number: number, place: Partial<PlaceView> | null): ThreadView => ({
	number,
	place: place && { version: 1, path: 'a', before: false, line: 1, ...place },
	quote: '',
	comments: [],
	resolvedBy: null,
	resolvable: false
});

const numbers = (threads: ThreadView[]) => threads.map((t) => t.number);

describe('placeThreads', () => {
	it('puts threads under the line of their side, in order', () => {
		const threads = [
			thread(1, { line: 2 }),
			thread(2, { line: 2, before: true }),
			thread(3, { line: 2 })
		];
		const { placed, others } = placeThreads(threads, [file('a')], () => true);
		expect(numbers(placed['f-a'].a2)).toEqual([1, 3]);
		expect(numbers(placed['f-a'].b2)).toEqual([2]);
		expect(others).toEqual([]);
	});

	it('gives back what is on no line of the page', () => {
		const threads = [
			thread(1, null),
			thread(2, { line: 9 }),
			thread(3, { path: 'b' }),
			thread(4, { line: 3, before: true })
		];
		const { placed, others } = placeThreads(threads, [file('a')], () => true);
		expect(placed).toEqual({});
		expect(numbers(others)).toEqual([1, 2, 3, 4]);
	});

	it('shows no thread on a file whose contents changed', () => {
		const threads = [thread(1, {}), thread(2, { before: true })];
		const same = (_: PlaceView, content: string) => content === 'old';
		const { placed, others } = placeThreads(threads, [file('a')], same);
		expect(numbers(others)).toEqual([1]);
		expect(numbers(placed['f-a'].b1)).toEqual([2]);
	});

	it('finds the old side of a moved file by its old path', () => {
		const threads = [
			thread(1, { path: 'was', before: true }),
			thread(2, { path: 'was' }),
			thread(3, {})
		];
		const { placed, others } = placeThreads(threads, [file('a', { fromPath: 'was' })], () => true);
		expect(numbers(placed['f-a'].b1)).toEqual([1]);
		expect(numbers(placed['f-a'].a1)).toEqual([3]);
		expect(numbers(others)).toEqual([2]);
	});
});

describe('readLineKey', () => {
	it('reads what is written, and nothing else', () => {
		expect(readLineKey(lineKey(true, 12))).toEqual({ before: true, line: 12 });
		expect(readLineKey(lineKey(false, 1))).toEqual({ before: false, line: 1 });
		for (const text of ['', 'a', 'a0', 'c1', 'a1b', 'a-1', 'a1.5', 'a9999999999']) {
			expect(readLineKey(text), text).toBeNull();
		}
	});
});
