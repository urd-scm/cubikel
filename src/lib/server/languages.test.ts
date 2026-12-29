import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EntryKind } from '../gen/urd/repo/v1/repo_pb.js';
import type { Clients } from './urd';

// A store of folders: each named by one byte, with files (name, size) and folders (name, id).
type Folder = Record<string, number | { dir: number }>;
let store: Record<number, Folder>;
let asked: number[];
let fails: boolean;
let release: (() => void) | null;
let hold: Promise<void> | null;

const clients = {
	repo: {
		rootTree: ({ at }: { at: Uint8Array }) => Promise.resolve({ tree: at }),
		listTree: async ({
			tree,
			after,
			limit
		}: {
			tree: Uint8Array;
			after?: string;
			limit: bigint;
		}) => {
			asked.push(tree[0]);
			if (hold) await hold;
			if (fails) throw new Error('down');
			const all = Object.entries(store[tree[0]])
				.sort(([a], [b]) => (a < b ? -1 : 1))
				.filter(([name]) => after === undefined || name > after);
			const page = all.slice(0, Number(limit));
			return {
				listing: {
					entries: page.map(([name, what]) =>
						typeof what === 'number'
							? {
									name,
									kind: name.endsWith('link.rs') ? EntryKind.SYMLINK : EntryKind.REGULAR,
									size: BigInt(what)
								}
							: { name, kind: EntryKind.DIR, id: Uint8Array.of(what.dir), size: 0n }
					),
					more: page.length < all.length
				}
			};
		}
	}
} as unknown as Clients;

const root = (id: number) => Uint8Array.of(id);
const names = (languages: unknown) =>
	(languages as { name: string; share: number }[]).map(({ name, share }) => [name, share]);

beforeEach(() => {
	vi.resetModules();
	store = {
		1: { 'a.rs': 60, 'README.md': 900, 'link.rs': 500, src: { dir: 2 }, vendor: { dir: 3 } },
		2: { 'b.rs': 20, 'c.css': 20, deep: { dir: 4 } },
		3: { 'd.go': 999 },
		4: {},
		5: { 'a.rs': 160, src: { dir: 2 } }
	};
	asked = [];
	fails = false;
	hold = null;
	release = null;
});

describe('the languages of a repository', () => {
	it('are counted at any depth, without what is left out', async () => {
		const { languagesOf } = await import('./languages');
		expect(names(await languagesOf(clients, 'r', root(1), 3))).toEqual([
			['Rust', 0.8],
			['CSS', 0.2]
		]);
		expect(asked.sort()).toEqual([1, 2, 4]);
	});

	it('are counted again only in the folders that changed', async () => {
		const { languagesOf } = await import('./languages');
		await languagesOf(clients, 'r', root(1), 3);
		asked = [];
		await languagesOf(clients, 'r', root(1), 3);
		expect(asked).toEqual([]);
		expect(names(await languagesOf(clients, 'r', root(5), 2))).toEqual([
			['Rust', 0.9],
			['CSS', 0.1]
		]);
		expect(asked).toEqual([5]);
	});

	it('are read from every page of a large folder', async () => {
		store[4] = Object.fromEntries(
			Array.from({ length: 2500 }, (_, i) => [`f${String(i).padStart(4, '0')}.go`, 1])
		);
		const { languagesOf } = await import('./languages');
		expect(names(await languagesOf(clients, 'r', root(4), 0))).toEqual([['Go', 1]]);
		expect(asked).toEqual([4, 4, 4]);
	});

	it('do not hold a page: it shows the last ones known meanwhile', async () => {
		const { languagesOf } = await import('./languages');
		hold = new Promise((go) => (release = go));
		expect(await languagesOf(clients, 'r', root(1), 3, 5)).toBe('counting');
		release?.();
		hold = null;
		const first = await languagesOf(clients, 'r', root(1), 3);
		expect(names(first)[0]).toEqual(['Rust', 0.8]);
		hold = new Promise((go) => (release = go));
		expect(await languagesOf(clients, 'r', root(5), 2, 5)).toEqual(first);
		release?.();
	});

	it('are none when the server fails, and are tried again', async () => {
		const { languagesOf } = await import('./languages');
		fails = true;
		expect(await languagesOf(clients, 'r', root(1), 3)).toBeNull();
		fails = false;
		expect(names(await languagesOf(clients, 'r', root(1), 3))[0]).toEqual(['Rust', 0.8]);
	});

	it('are not counted in a repository of too many folders', async () => {
		const { languagesOf, MAX_FOLDERS } = await import('./languages');
		expect(await languagesOf(clients, 'r', root(1), MAX_FOLDERS + 1)).toBeNull();
		expect(asked).toEqual([]);
	});

	it('are asked a few folders at a time', async () => {
		store[1] = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`d${i}`, { dir: i + 10 }]));
		for (let i = 0; i < 60; i++) store[i + 10] = { 'a.go': 1 };
		let now = 0;
		let most = 0;
		const listTree = clients.repo.listTree.bind(clients.repo);
		const watched = {
			repo: {
				...clients.repo,
				listTree: async (request: Parameters<typeof listTree>[0]) => {
					most = Math.max(most, ++now);
					await new Promise((go) => setTimeout(go, 1));
					now--;
					return listTree(request);
				}
			}
		} as unknown as Clients;
		const { languagesOf } = await import('./languages');
		expect(names(await languagesOf(watched, 'r', root(1), 60, 5000))).toEqual([['Go', 1]]);
		expect(most).toBe(8);
	});
});
