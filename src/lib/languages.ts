/**
 * The languages a repository is written in, from the names of its files.
 *
 * Only what people write as code is counted: programs, styles and pages. Data (JSON, YAML…)
 * and prose (Markdown…) would hide it. What was not written in the repository is left out too:
 * vendored folders, builds, and files that tools generate. Urd knows none of this: it gives
 * names and sizes, and these rules are the forge's.
 */

/** Each language: its colour, readable by day and at night, and the extensions of its files. */
const TABLE: Record<string, [colour: string, extensions: string]> = {
	Assembly: ['#7d6a2c', 'asm s'],
	Batchfile: ['#7a8a1f', 'bat cmd'],
	'C#': ['#3f8f3a', 'cs'],
	'C++': ['#c94f7f', 'cc cpp cxx hh hpp hxx'],
	C: ['#6f7480', 'c'],
	Clojure: ['#5f8f2f', 'clj cljs cljc'],
	CMake: ['#b0466a', 'cmake'],
	CSS: ['#6b6fd0', 'css'],
	Dart: ['#1f8f9f', 'dart'],
	Dockerfile: ['#4f7489', 'dockerfile'],
	Elixir: ['#84608f', 'ex exs'],
	Erlang: ['#b8447a', 'erl hrl'],
	Go: ['#1a8fb5', 'go'],
	Haskell: ['#75689f', 'hs'],
	HTML: ['#cf5a33', 'html htm'],
	Java: ['#a86a1c', 'java'],
	JavaScript: ['#9a7d0a', 'js mjs cjs jsx'],
	jq: ['#b8578a', 'jq'],
	Julia: ['#9a5fb0', 'jl'],
	Kotlin: ['#9560d8', 'kt kts'],
	Lex: ['#a37a2a', 'l'],
	Lua: ['#4a63c0', 'lua'],
	M4: ['#8a7a4a', 'm4 ac'],
	Makefile: ['#4d8a2a', 'mk am'],
	Nix: ['#5a7fd0', 'nix'],
	'Objective-C': ['#4a86d8', 'm mm'],
	OCaml: ['#c9651a', 'ml mli'],
	Perl: ['#2f7f9a', 'pl pm'],
	PHP: ['#6a76ad', 'php'],
	PowerShell: ['#2f6fb5', 'ps1 psm1'],
	Python: ['#3d78a8', 'py pyi'],
	R: ['#2f82d8', 'r'],
	Roff: ['#8f8060', 'roff'],
	Ruby: ['#b83a42', 'rb'],
	Rust: ['#a8673f', 'rs'],
	Scala: ['#c2404a', 'scala sc'],
	SCSS: ['#c0578c', 'scss sass'],
	Shell: ['#4f9130', 'sh bash zsh fish'],
	Svelte: ['#dc5420', 'svelte'],
	Swift: ['#d2552f', 'swift'],
	TypeScript: ['#3a76c4', 'ts mts cts tsx'],
	'Vim Script': ['#2a8a4a', 'vim'],
	Vue: ['#2f9468', 'vue'],
	Yacc: ['#6a8a3a', 'y'],
	Zig: ['#b87414', 'zig']
};

/** The colour of the languages shown together. */
export const OTHER_COLOUR = '#82748a';

/** A `.h` file is C or C++: which one is known once the whole repository is counted. */
export const HEADER = 'h';

const BY_EXTENSION = new Map<string, string>([
	...Object.entries(TABLE).flatMap(([name, [, extensions]]) =>
		extensions.split(' ').map((extension) => [extension, name] as const)
	),
	[HEADER, HEADER]
]);

const BY_NAME = new Map([
	['cmakelists.txt', 'CMake'],
	['makefile', 'Makefile'],
	['gnumakefile', 'Makefile'],
	['dockerfile', 'Dockerfile'],
	['rakefile', 'Ruby'],
	['gemfile', 'Ruby']
]);

/** The files that tools write, which carry the extension of a language. */
const GENERATED = /\.min\.(js|css)$|[._-](pb|generated|gen)\.\w+$|_pb2?(_grpc)?\.\w+$|\.d\.ts$/;

/** The folders whose files were not written in the repository, or that explain it. */
const LEFT_OUT = new Set([
	'node_modules',
	'vendor',
	'vendored',
	'third_party',
	'third-party',
	'bower_components',
	'dist',
	'__generated__',
	'doc',
	'docs',
	'documentation',
	'examples',
	'samples'
]);

/** Whether the files of a folder of this name count. */
export const countsFolder = (name: string) => !LEFT_OUT.has(name.toLowerCase());

/** The language a file of this name counts for; null for none. */
export function languageOfFile(name: string): string | null {
	const lower = name.toLowerCase();
	if (GENERATED.test(lower)) return null;
	const named = BY_NAME.get(lower);
	if (named) return named;
	const dot = lower.lastIndexOf('.');
	return dot <= 0 ? null : (BY_EXTENSION.get(lower.slice(dot + 1)) ?? null);
}

/** The part of a repository written in one language. */
export interface LanguageShare {
	name: string;
	colour: string;
	/** Its part of the code, from 0 to 1. */
	share: number;
}

/** The most languages named; the smaller ones are shown together. */
export const SHOWN = 6;

/** The shares of the languages with these sizes in bytes, the largest first. */
export function sharesOf(sizes: ReadonlyMap<string, number>): LanguageShare[] {
	const all = new Map(sizes);
	const headers = all.get(HEADER) ?? 0;
	all.delete(HEADER);
	if (headers > 0) {
		const owner = (all.get('C++') ?? 0) > (all.get('C') ?? 0) ? 'C++' : 'C';
		all.set(owner, (all.get(owner) ?? 0) + headers);
	}
	const total = [...all.values()].reduce((sum, size) => sum + size, 0);
	if (total === 0) return [];
	const shares = [...all]
		.filter(([, size]) => size > 0)
		.sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
		.map(([name, size]) => ({ name, colour: TABLE[name][0], share: size / total }));
	// One language alone past the last place is named rather than called "Other".
	if (shares.length <= SHOWN + 1) return shares;
	const rest = shares.slice(SHOWN).reduce((sum, { share }) => sum + share, 0);
	return [...shares.slice(0, SHOWN), { name: 'Other', colour: OTHER_COLOUR, share: rest }];
}

/** A share as it is written: `61.4%`. */
export function percent(share: number): string {
	if (share < 0.001) return '<0.1%';
	// All but a little is not all.
	if (share < 1 && share > 0.999) return '>99.9%';
	return `${(share * 100).toFixed(1)}%`;
}

/** Every colour, for the tests. */
export const COLOURS = [...Object.values(TABLE).map(([colour]) => colour), OTHER_COLOUR];
