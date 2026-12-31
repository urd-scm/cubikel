import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Clients } from './urd';

type Made = [name: string, email: string, model?: string];
const id = (n: number) => new Uint8Array(32).fill(n);

/** The changesets of a history, the oldest first: the nth has the id n. */
let made: Made[];
let asked: { include: number; exclude: number | undefined }[];
/** Changesets that are not in the history of the last. */
let apart: Set<number>;

const clients = {
	view: {
		history: (range: { include: Uint8Array[]; exclude: Uint8Array[]; limit: bigint }) => {
			const [from, to] = [range.include[0][0], range.exclude.at(0)?.[0]];
			asked.push({ include: from, exclude: to });
			const all = [];
			for (let n = from; n > 0; n--) {
				if (to !== undefined && n <= to && !apart.has(n)) break;
				if (n !== from && apart.has(n)) continue;
				const [name, email, model] = made[n - 1];
				all.push({ n, author: { name, email }, agent: model ? { model } : undefined });
			}
			// Two at a time.
			const page = all.slice(0, Math.min(2, Number(range.limit)));
			const next = all.at(page.length);
			const rest = next && {
				include: [{ value: id(next.n) }],
				exclude: range.exclude.map((value) => ({ value }))
			};
			return Promise.resolve({ changesets: page, rest });
		}
	}
} as unknown as Clients;

beforeEach(() => {
	vi.resetModules();
	asked = [];
	apart = new Set();
	made = [
		['Ada', 'ada@old.example'],
		['bob', 'bob@example.com', 'acme,large,2.1'],
		['Ada', 'ada@example.com'],
		['Bob Worker', 'Bob@example.com', 'acme,large,2.1'],
		['Ada', 'ada@example.com', 'claude,opus,5.6']
	];
});

const read = async (at: number, patience?: number) => {
	const { contributorsOfRepository } = await import('./contributors');
	return contributorsOfRepository(clients, 'r', id(at), patience);
};

describe('the contributors of a repository', () => {
	it('are people, by email then by name, and agents, by model', async () => {
		expect(await read(5)).toEqual({
			people: [
				{ name: 'Ada', model: null, changes: 3 },
				{ name: 'Bob Worker', model: null, changes: 2 }
			],
			agents: [
				{ name: 'Acme Large 2.1', model: 'acme,large,2.1', changes: 2 },
				{ name: 'Claude Opus 5.6', model: 'claude,opus,5.6', changes: 1 }
			]
		});
	});

	it('are read again only for what is new', async () => {
		await read(3);
		asked = [];
		const then = await read(5);
		expect(asked).toEqual([
			{ include: 3, exclude: 5 },
			{ include: 5, exclude: 3 }
		]);
		asked = [];
		expect(await read(5)).toEqual(then);
		expect(asked).toEqual([]);
		vi.resetModules();
		expect(await read(5)).toEqual(then);
	});

	it('are counted from the start when the history is another', async () => {
		await read(3);
		apart = new Set([3]);
		const found = await read(5);
		expect(found).toMatchObject({ people: [{ changes: 2 }, { changes: 2 }] });
	});

	it('do not hold a page, and leave it whole when they fail', async () => {
		const history = vi.spyOn(clients.view, 'history');
		history.mockReturnValueOnce(new Promise(() => {}) as never);
		expect(await read(5, 5)).toBe('counting');
		vi.spyOn(console, 'error').mockImplementation(() => {});
		history.mockRejectedValueOnce(new Error('no'));
		expect(await read(4)).toBeNull();
		history.mockRestore();
	});
});
