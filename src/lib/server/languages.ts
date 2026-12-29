/**
 * The languages of a repository, counted from its tree.
 *
 * A stored folder is named by the hash of what it holds, so its count never changes: it is kept
 * under that id, and after a commit only the folders on the way to the changed files are read
 * again. The first count of a large repository takes many calls: a page waits for it a moment,
 * and otherwise shows the last one known, or that it is under way.
 */

import { countsFolder, languageOfFile, sharesOf, type LanguageShare } from '../languages';
import { toHex } from '../hex';
import { EntryKind, type Entry } from '../gen/urd/repo/v1/repo_pb.js';
import type { Clients } from './urd';

/** The most folders of a repository whose languages are counted: past them, none are shown. */
export const MAX_FOLDERS = 20_000;
/** The most calls under way at once, for all repositories. */
const AT_ONCE = 8;
/** The most entries asked in a call. */
const PAGE = 1000n;
/** The most folders whose counts are kept. */
const KEPT = 100_000;
/** How long a page waits for a count. */
const PATIENCE_MS = 400;

type Sizes = ReadonlyMap<string, number>;
/** What a page knows of the languages: the shares, `counting`, or null if they are not counted. */
export type Languages = LanguageShare[] | 'counting' | null;

const folders = new Map<string, Promise<Sizes>>();
const latest = new Map<string, LanguageShare[]>();

let running = 0;
const waiting: (() => void)[] = [];

/** Runs a call once fewer than `AT_ONCE` are under way. */
async function inTurn<T>(call: () => Promise<T>): Promise<T> {
	// A call that ends hands its place to the next one, so `running` stays as it is.
	if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
	else running++;
	try {
		return await call();
	} finally {
		const next = waiting.shift();
		if (next) next();
		else running--;
	}
}

async function entriesOf(c: Clients, tree: Uint8Array): Promise<Entry[]> {
	const entries: Entry[] = [];
	for (;;) {
		const after = entries.at(-1)?.name;
		const { listing } = await inTurn(() => c.repo.listTree({ tree, after, limit: PAGE }));
		entries.push(...(listing?.entries ?? []));
		if (!listing?.more || listing.entries.length === 0) return entries;
	}
}

/** The bytes of each language in a stored folder, at any depth. */
function sizesOf(c: Clients, tree: Uint8Array): Promise<Sizes> {
	const key = toHex(tree);
	const known = folders.get(key);
	// The most recently used are last, and the first go when there are too many.
	folders.delete(key);
	const sizes = known ?? count(c, tree);
	folders.set(key, sizes);
	if (!known) {
		sizes.catch(() => folders.delete(key));
		for (const oldest of folders.keys()) {
			if (folders.size <= KEPT) break;
			folders.delete(oldest);
		}
	}
	return sizes;
}

async function count(c: Clients, tree: Uint8Array): Promise<Sizes> {
	const sizes = new Map<string, number>();
	const add = (language: string, size: number) =>
		sizes.set(language, (sizes.get(language) ?? 0) + size);
	const inside: Promise<Sizes>[] = [];
	for (const entry of await entriesOf(c, tree)) {
		if (entry.kind === EntryKind.DIR) {
			if (countsFolder(entry.name)) inside.push(sizesOf(c, entry.id));
		} else if (entry.kind === EntryKind.REGULAR || entry.kind === EntryKind.EXECUTABLE) {
			const language = languageOfFile(entry.name);
			if (language) add(language, Number(entry.size));
		}
	}
	for (const below of await Promise.all(inside)) {
		for (const [language, size] of below) add(language, size);
	}
	return sizes;
}

/**
 * The languages of a repository at the changeset `at`, whose tree holds `dirs` folders. It never
 * throws: a page is whole without them.
 */
export async function languagesOf(
	c: Clients,
	repo: string,
	at: Uint8Array,
	dirs: number,
	patience = PATIENCE_MS
): Promise<Languages> {
	if (dirs > MAX_FOLDERS) return null;
	const counted = (async () => {
		const { tree } = await c.repo.rootTree({ at });
		const shares = sharesOf(await sizesOf(c, tree));
		latest.set(repo, shares);
		return shares;
	})().catch(() => null);
	let timer: NodeJS.Timeout | undefined;
	const late = new Promise<'late'>((done) => {
		timer = setTimeout(() => done('late'), patience);
	});
	const first = await Promise.race([counted, late]);
	clearTimeout(timer);
	return first === 'late' ? (latest.get(repo) ?? 'counting') : first;
}
