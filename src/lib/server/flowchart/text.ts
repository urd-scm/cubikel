/**
 * The size of a label, without a browser: from the widths of the letters of Archivo, the
 * font of the page, at its two weights. Other letters are counted wide, so that a box is
 * rather too large than too small.
 */

import type { Label, Run } from './parse';

export const FONT = 15;
export const LINE = 20;
/** The width past which a line is broken between words. */
const WRAP = 230;

/** The widths of the characters from space to `~`, in thousandths of the font's size. */
// prettier-ignore
const NORMAL = [209,273,374,582,510,950,692,209,355,355,407,625,277,333,277,294,573,521,567,573,555,571,573,553,574,573,296,296,625,625,625,578,1005,682,698,728,734,677,612,796,736,267,559,662,536,847,736,788,665,788,727,673,606,731,648,924,680,655,635,296,294,296,625,485,187,545,567,519,567,548,280,556,563,225,223,514,225,860,563,570,567,567,332,510,297,562,504,723,513,504,498,353,245,353,625];
// prettier-ignore
const BOLD = [200,292,444,583,541,966,729,246,357,357,407,636,300,333,300,298,575,576,576,576,577,575,576,576,576,575,336,336,636,636,636,613,998,709,706,721,728,672,609,794,732,282,585,695,570,844,732,782,670,782,717,667,619,724,671,954,686,677,634,339,298,339,636,507,209,556,592,547,592,561,307,591,584,252,250,543,252,861,584,598,592,592,362,541,314,583,529,758,546,529,509,394,245,394,636];

function runWidth(run: Run): number {
	const widths = run.bold ? BOLD : NORMAL;
	let sum = 0;
	for (const character of run.text) {
		const code = character.codePointAt(0) ?? 0;
		sum += widths[code - 32] ?? (code < 0x1100 ? 640 : 1000);
	}
	return (sum * FONT) / 1000;
}

/** The width of a line of a label. */
export const lineWidth = (line: Run[]) => line.reduce((sum, run) => sum + runWidth(run), 0);

/** A label with its long lines broken between words. */
export function wrapped(label: Label): Label {
	return label.flatMap((line) => {
		if (lineWidth(line) <= WRAP) return [line];
		const lines: Run[][] = [[]];
		for (const run of line) {
			for (const word of run.text.split(/(?<= )/)) {
				const piece = { ...run, text: word };
				const current = lines[lines.length - 1];
				if (current.length > 0 && lineWidth([...current, piece]) > WRAP) lines.push([piece]);
				else current.push(piece);
			}
		}
		return lines;
	});
}

/** The size a label takes. */
export function sizeOf(label: Label): { width: number; height: number } {
	return { width: Math.ceil(Math.max(0, ...label.map(lineWidth))), height: label.length * LINE };
}
