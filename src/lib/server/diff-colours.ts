/**
 * The colours of a diff's lines.
 *
 * A hunk alone does not say what its lines are: one may start inside a comment, or in the
 * script of a page. So each side's whole contents are highlighted, and a hunk's lines are
 * taken from them by their numbers. Highlighting is slow, so a page does so for a bounded
 * number of bytes, and what is highlighted is kept. Past that bound, or when the contents
 * cannot be read, a hunk's lines are highlighted alone, which is right but for those cases.
 */

import { decodeText } from '../content';
import type { NumberedLine } from '../diff';
import { languageOf, type Language } from '../language';
import { highlightCached, highlightText, plainLines } from './highlight';

/** The most bytes of whole contents highlighted for one page of a diff. */
export const COLOURED_BYTES = 256 * 1024;

/** The contents of a side of a file: where they are, their id and their size. */
export interface DiffContents {
	path: string;
	id: string;
	size: number;
}

/** A file of a diff: its sides, and the lines of each of its hunks. */
export interface DiffSides {
	before: DiffContents | null;
	after: DiffContents | null;
	hunks: NumberedLine[][];
}

type Read = (side: DiffContents) => Promise<Uint8Array | undefined>;
type SideName = 'before' | 'after';

/** The side a line is taken from: an unchanged one, from the new side. */
const sideOf = (line: NumberedLine): SideName => (line.kind === 'removed' ? 'before' : 'after');

/**
 * The HTML of each line of each hunk of each file; null for a line shown without colours,
 * as those of a file in no language the forge knows are.
 */
export async function colourDiff(files: DiffSides[], read: Read): Promise<(string | null)[][][]> {
	let left = COLOURED_BYTES;
	// The reads start together; the highlighting is done one file after the other.
	const reads = files.map((file) => {
		const used = new Set(file.hunks.flat().map(sideOf));
		const sides = [...used].flatMap((name) => file[name] ?? []);
		const size = sides.reduce((sum, side) => sum + side.size, 0);
		if (size > left || sides.some((side) => languageOf(side.path) === null)) return null;
		left -= size;
		const start = (name: SideName) => {
			const side = file[name];
			return side && used.has(name) ? read(side).catch(() => undefined) : undefined;
		};
		return { before: start('before'), after: start('after') };
	});
	const result: (string | null)[][][] = [];
	for (const [f, file] of files.entries()) {
		const whole = {
			before: await wholeLines(file.before, await reads[f]?.before),
			after: await wholeLines(file.after, await reads[f]?.after)
		};
		const hunks: (string | null)[][] = [];
		for (const lines of file.hunks) {
			const alone = {
				before: whole.before ? null : await aloneLines(file.before, lines, 'before'),
				after: whole.after ? null : await aloneLines(file.after, lines, 'after')
			};
			hunks.push(
				lines.map((line) => {
					const name = sideOf(line);
					return whole[name]?.(line) ?? alone[name]?.get(line) ?? null;
				})
			);
		}
		result.push(hunks);
	}
	return result;
}

/** Highlighting holds the server: other requests go on between two texts. */
const breathe = () => new Promise((resume) => setImmediate(resume));

/** The HTML of a line, from the whole contents of its side; null if they do not hold it there. */
async function wholeLines(
	side: DiffContents | null,
	bytes: Uint8Array | undefined
): Promise<((line: NumberedLine) => string | null) | null> {
	if (!side || !bytes) return null;
	await breathe();
	const { text } = decodeText(bytes);
	const coloured = await highlightCached(side.id, text, languageOf(side.path));
	const plain = plainLines(text);
	return (line) => {
		const at = ((line.kind === 'removed' ? line.before : line.after) ?? 0) - 1;
		return plain[at] === plainLines(withoutReturn(line.text))[0] ? (coloured[at] ?? null) : null;
	};
}

/** The HTML of a hunk's lines of one side, highlighted alone. */
async function aloneLines(
	side: DiffContents | null,
	lines: NumberedLine[],
	name: SideName
): Promise<Map<NumberedLine, string> | null> {
	const language: Language | null = side && languageOf(side.path);
	// The unchanged lines are read too: they say what the changed ones between them are.
	const held = lines.filter((line) => line.kind === 'unchanged' || sideOf(line) === name);
	if (language === null || !held.some((line) => sideOf(line) === name)) return null;
	await breathe();
	const text = held.map((line) => withoutReturn(line.text) + '\n').join('');
	const coloured = await highlightText(text, language);
	return new Map(held.map((line, i) => [line, coloured[i] ?? '']));
}

const withoutReturn = (text: string) => text.replace(/\r$/, '');
