import { describe, expect, it } from 'vitest';
import { COLOURS, countsFolder, languageOfFile, percent, sharesOf } from './languages';

describe('the language of a file', () => {
	it('is known from its name', () => {
		const of = Object.fromEntries(
			[
				'main.rs',
				'a.test.TS',
				'x.tsx',
				'Makefile',
				'Dockerfile',
				'web.Dockerfile',
				'CMakeLists.txt',
				'a.h'
			].map((name) => [name, languageOfFile(name)])
		);
		expect(of).toEqual({
			'main.rs': 'Rust',
			'a.test.TS': 'TypeScript',
			'x.tsx': 'TypeScript',
			Makefile: 'Makefile',
			Dockerfile: 'Dockerfile',
			'web.Dockerfile': 'Dockerfile',
			'CMakeLists.txt': 'CMake',
			'a.h': 'h'
		});
	});
	it('is none for data, prose, and what tools write', () => {
		for (const name of [
			'package.json',
			'README.md',
			'Cargo.lock',
			'a.toml',
			'.rs',
			'rs',
			'constructor',
			'x.constructor',
			'jquery.min.js',
			'repo_pb.ts',
			'repo.pb.go',
			'repo_pb2.py',
			'draw.d.ts'
		]) {
			expect(languageOfFile(name), name).toBeNull();
		}
	});
	it('does not count vendored folders and documentation', () => {
		expect(['src', 'node_modules', 'Vendor', 'docs', 'documents'].map(countsFolder)).toEqual([
			true,
			false,
			false,
			false,
			true
		]);
	});
});

describe('the shares of languages', () => {
	const shares = (sizes: Record<string, number>) =>
		sharesOf(new Map(Object.entries(sizes))).map(({ name, share }) => [name, share]);

	it('go from the largest, and add up to one', () => {
		expect(shares({ CSS: 1, Rust: 7, Shell: 2 })).toEqual([
			['Rust', 0.7],
			['Shell', 0.2],
			['CSS', 0.1]
		]);
		expect(shares({})).toEqual([]);
		expect(shares({ Rust: 0 })).toEqual([]);
	});
	it('put the smallest together, unless there is only one', () => {
		const seven = { Rust: 70, C: 10, Go: 6, CSS: 5, HTML: 4, Lua: 3, Zig: 2 };
		expect(shares(seven).at(-1)).toEqual(['Zig', 0.02]);
		const eight = shares({ ...seven, Zig: 1, Nix: 1 });
		expect(eight).toHaveLength(7);
		expect(eight.at(-1)).toEqual(['Other', 0.02]);
	});
	it('give headers to the one of C and C++ there is more of', () => {
		expect(shares({ h: 5, 'C++': 5 })).toEqual([['C++', 1]]);
		expect(shares({ h: 5, 'C++': 1, C: 4 })).toEqual([
			['C', 0.9],
			['C++', 0.1]
		]);
		expect(shares({ h: 5 })).toEqual([['C', 1]]);
	});
	it('are written with one decimal, and never round to nothing or to all', () => {
		expect([1, 0.61449, 0.001, 0.0004, 0.9996].map(percent)).toEqual([
			'100.0%',
			'61.4%',
			'0.1%',
			'<0.1%',
			'>99.9%'
		]);
	});
	it('have colours that stand out by day and at night', () => {
		const light = (hex: string) => {
			const [r, g, b] = [1, 3, 5].map((i) => {
				const v = parseInt(hex.slice(i, i + 2), 16) / 255;
				return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const contrast = (a: string, b: string) => {
			const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
			return (x + 0.05) / (y + 0.05);
		};
		expect(new Set(COLOURS).size).toBe(COLOURS.length);
		for (const colour of COLOURS) {
			expect(contrast(colour, '#ffffff'), `${colour} by day`).toBeGreaterThanOrEqual(3);
			expect(contrast(colour, '#1f0b25'), `${colour} at night`).toBeGreaterThanOrEqual(3);
		}
	});
});
