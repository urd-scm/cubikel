import { describe, expect, it, vi } from 'vitest';
import type { NumberedLine } from '../diff';
import { colourDiff, COLOURED_BYTES } from './diff-colours';

const encode = (text: string) => new TextEncoder().encode(text);
const line = (
	kind: NumberedLine['kind'],
	text: string,
	before: number | null,
	after: number | null
): NumberedLine => ({ kind, text, before, after, noNewline: false, notUtf8: false });

let ids = 0;
/** A file of a diff whose sides hold these texts; each has contents of its own. */
function file(path: string, before: string | null, after: string | null, lines: NumberedLine[]) {
	const side = (text: string | null) =>
		text === null ? null : { path, id: `id-${ids++}`, size: encode(text).length, text };
	return { before: side(before), after: side(after), hunks: [lines] };
}
type TestFile = ReturnType<typeof file>;

/** Reads contents from the files themselves. */
const reader = (files: TestFile[]) =>
	vi.fn((side: { id: string }) => {
		const found = files.flatMap((f) => [f.before, f.after]).find((s) => s?.id === side.id);
		return Promise.resolve(found ? encode(found.text) : undefined);
	});

describe('the colours of a diff', () => {
	it('are those of the whole file, on each side', async () => {
		const files = [
			file('a.ts', '/*\nconst a = 1;\n*/\nlet x;\n', '/*\nconst b = 1;\n*/\nlet x;\n', [
				line('removed', 'const a = 1;', 2, null),
				line('added', 'const b = 1;', null, 2),
				line('unchanged', 'let x;', 4, 4)
			])
		];
		const [[html]] = await colourDiff(files, reader(files));
		// Inside a comment that starts above the hunk, so all of it is a comment.
		expect(html[0]).toBe('<span class="tk-comment">const a = 1;</span>');
		expect(html[1]).toBe('<span class="tk-comment">const b = 1;</span>');
		expect(html[2]).toMatch(/<span class="tk-[a-z-]+">let<\/span>/);
	});

	it('keep what the code holds as text', async () => {
		const text = 'const s = "</span><script>alert(1)</script>";';
		const files = [file('a.ts', null, text + '\n', [line('added', text, null, 1)])];
		const [[html]] = await colourDiff(files, reader(files));
		expect(html[0]).not.toContain('<script');
		expect(html[0]).toContain('&lt;script&gt;');
	});

	it('are none for a line that is not the one of the contents', async () => {
		const files = [
			file('a.ts', null, 'let a;\n', [
				line('added', 'let b;', null, 1),
				line('added', 'x', null, 9)
			])
		];
		expect(await colourDiff(files, reader(files))).toEqual([[[null, null]]]);
	});

	it('take lines that end with a carriage return', async () => {
		const files = [
			file('a.ts', null, 'let a;\r\nlet b;\r\n', [line('added', 'let b;\r', null, 2)])
		];
		const [[html]] = await colourDiff(files, reader(files));
		expect(html[0]).toContain('<span');
	});

	it('are none for a file without a language, whose contents are not read', async () => {
		const files = [file('notes', null, 'let a;\n', [line('added', 'let a;', null, 1)])];
		const read = reader(files);
		expect(await colourDiff(files, read)).toEqual([[[null]]]);
		expect(read).not.toHaveBeenCalled();
	});

	it('are those of the lines alone when the contents cannot be read', async () => {
		const files = [file('a.ts', null, 'let a;\n', [line('added', 'let a;', null, 1)])];
		const [[html]] = await colourDiff(files, () => Promise.reject(new Error('denied')));
		expect(html[0]).toContain('<span');
	});

	it('are those of the lines alone past the most a page highlights whole', async () => {
		const long = 'let a;\n'.repeat(COLOURED_BYTES / 7 + 1);
		const files = [
			file('a.ts', long, long, [
				line('unchanged', '/*', 1, 1),
				line('removed', 'let a;', 2, null),
				line('added', 'let b;', null, 2),
				line('unchanged', '*/', 3, 3),
				line('added', 'let c;', null, 4)
			]),
			file('b.ts', null, 'let b;\n', [line('added', 'let b;', null, 1)])
		];
		const read = reader(files);
		const [[a], [b]] = await colourDiff(files, read);
		expect(a[1]).toBe('<span class="tk-comment">let a;</span>');
		expect(a[2]).toBe('<span class="tk-comment">let b;</span>');
		expect(a[4]).toMatch(/<span class="tk-[a-z-]+">let<\/span>/);
		// A small file after it is still read whole.
		expect(b[0]).toContain('<span');
		expect(read).toHaveBeenCalledTimes(1);
	});
});
