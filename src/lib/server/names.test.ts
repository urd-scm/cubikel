import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toHex } from '../hex';
import type { Clients } from './urd';

// Names, each with the byte its changeset is named by, and the date of each changeset.
let named: Record<string, number>;
let dates: Record<number, number>;
let asked: number[];

const idOf = (byte: number) => new Uint8Array(32).fill(byte);
type Page = { after?: string; limit: bigint };

function page({ after, limit }: Page) {
	const all = Object.keys(named).sort();
	const rest = all.filter((name) => after === undefined || name > after);
	return { names: rest.slice(0, Number(limit)), more: rest.length > Number(limit) };
}

const c = {
	repo: {
		refs: (request: Page) => {
			const { names, more } = page(request);
			const refs = names.map((name) => ({ name, ref: { head: idOf(named[name]) } }));
			return Promise.resolve({ refs, more });
		},
		tagChangesets: (request: Page) => {
			const { names, more } = page(request);
			return Promise.resolve({
				tags: names.map((name) => ({ name, changeset: idOf(named[name]) })),
				more
			});
		}
	},
	view: {
		changesets: ({ ids }: { ids: Uint8Array[] }) => {
			asked.push(...ids.map((id) => id[0]));
			return Promise.resolve({
				changesets: ids.map((id) => ({
					changeset:
						id[0] in dates
							? {
									id: { hex: toHex(id) },
									committer: { time: { seconds: BigInt(dates[id[0]]) } }
								}
							: undefined
				}))
			});
		}
	}
} as unknown as Clients;

const names = (found: { names: { name: string }[] }) => found.names.map(({ name }) => name);

beforeEach(() => {
	vi.resetModules();
	named = { 'v1.0': 1, 'v1.9': 2, 'v1.10': 3, 'v0.9.1': 4 };
	dates = { 1: 100, 2: 200, 3: 300, 4: 250 };
	asked = [];
});

describe('the names of a repository', () => {
	it('go from the newest changeset, whatever their names', async () => {
		const { namesPage } = await import('./names');
		const found = await namesPage(c, 'tags', 3);
		expect(names(found)).toEqual(['v1.10', 'v0.9.1', 'v1.9']);
		expect(found.names[0].id).toBe('03'.repeat(32));
		expect(found.more).toBe(true);
		const rest = await namesPage(c, 'tags', 3, 'v1.9');
		expect([names(rest), rest.more]).toEqual([['v1.0'], false]);
	});

	it('at the same date go from the highest number', async () => {
		dates = { 1: 5, 2: 5, 3: 5, 4: 5 };
		const { namesPage } = await import('./names');
		expect(names(await namesPage(c, 'tags', 9))).toEqual(['v1.10', 'v1.9', 'v1.0', 'v0.9.1']);
	});

	it('put main before every other ref, and an unknown date last', async () => {
		named = { main: 1, fresh: 3, old: 2, gone: 9 };
		const { namesPage } = await import('./names');
		expect(names(await namesPage(c, 'refs', 9))).toEqual(['main', 'fresh', 'old', 'gone']);
		expect(names(await namesPage(c, 'tags', 9))).toEqual(['fresh', 'old', 'main', 'gone']);
	});

	it('ask the date of a changeset once', async () => {
		const { namesPage } = await import('./names');
		await namesPage(c, 'tags', 2);
		named['v2.0'] = 5;
		dates[5] = 400;
		asked = [];
		expect(names(await namesPage(c, 'tags', 1))).toEqual(['v2.0']);
		expect(asked).toEqual([5]);
	});

	it('stay in the order of names when they are too many', async () => {
		const { namesPage, MAX_ORDERED } = await import('./names');
		named = Object.fromEntries(
			Array.from({ length: MAX_ORDERED + 1 }, (_, i) => [`t${String(i).padStart(5, '0')}`, 1])
		);
		const found = await namesPage(c, 'tags', 2, 't00003');
		expect(names(found)).toEqual(['t00004', 't00005']);
		expect(found.more).toBe(true);
		expect(asked).toEqual([]);
	});
});
