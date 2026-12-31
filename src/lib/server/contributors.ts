/**
 * Who made the changesets of a repository: people, and the agents that worked for them.
 *
 * Its history is read once, then only what is new of it: the counts are kept with the changeset
 * they were made at. The first count of a long history takes many calls: a page waits for it a
 * moment, and otherwise shows the last one known, or that it is under way.
 */

import { modelName } from '../models';
import { toHex } from '../hex';
import type { Clients } from './urd';

/** The most changesets asked in a call. */
const PAGE = 1000n;
/** The most calls of a count: a longer history has no contributors shown. */
const MAX_PAGES = 200;
/** How long a page waits for a count. */
const PATIENCE_MS = 400;

export interface Contributor {
	name: string;
	/** The model of an agent; null for a person. */
	model: string | null;
	/** How many changesets. */
	changes: number;
}

export interface Contributors {
	/** The ones with the most changesets first. */
	people: Contributor[];
	agents: Contributor[];
}

type Tally = Map<string, Contributor>;
interface Count {
	at: string;
	/** By email, in small letters; by name where there is none. */
	people: Tally;
	/** By the name of the model. */
	agents: Tally;
}

const counted = new Map<string, Count>();
const running = new Map<string, Promise<Count>>();

function add(tally: Tally, key: string, name: string, model: string | null, changes: number) {
	const known = tally.get(key);
	if (known) known.changes += changes;
	else tally.set(key, { name, model, changes });
}

/** Counts the changesets of `at` that `before` hasn't. The first name met, the newest, is kept. */
async function count(c: Clients, at: Uint8Array, before: Count | null): Promise<Count> {
	const found: Count = { at: toHex(at), people: new Map(), agents: new Map() };
	let include: Uint8Array[] = [at];
	let exclude: Uint8Array[] = before ? [Uint8Array.from(Buffer.from(before.at, 'hex'))] : [];
	for (let pages = 0; ; pages++) {
		if (pages === MAX_PAGES) throw new Error('the history is too long to count');
		const { changesets, rest } = await c.view.history({ include, exclude, limit: PAGE });
		for (const { author, agent } of changesets) {
			const name = author?.name.trim() ?? '';
			add(found.people, (author?.email.trim() || name).toLowerCase(), name, null, 1);
			if (agent) {
				const model = modelName(agent.model);
				add(found.agents, model, model, agent.model, 1);
			}
		}
		if (!rest) break;
		include = rest.include.map(({ value }) => value);
		exclude = rest.exclude.map(({ value }) => value);
	}
	for (const kind of ['people', 'agents'] as const) {
		for (const [key, { name, model, changes }] of before?.[kind] ?? []) {
			add(found[kind], key, name, model, changes);
		}
	}
	return found;
}

/** The count at `at`: from the last one if nothing it counted has left the history. */
async function countAt(c: Clients, repo: string, at: Uint8Array): Promise<Count> {
	const last = counted.get(repo);
	if (last?.at === toHex(at)) return last;
	let before: Count | null = null;
	if (last) {
		const include = [Uint8Array.from(Buffer.from(last.at, 'hex'))];
		// A changeset that is gone from the server is one that left, too.
		const left = await c.view.history({ include, exclude: [at], limit: 1n }).catch(() => null);
		if (left?.changesets.length === 0 && !left.rest) before = last;
	}
	const now = await count(c, at, before);
	counted.set(repo, now);
	return now;
}

const byChanges = (a: Contributor, b: Contributor) =>
	b.changes - a.changes || a.name.localeCompare(b.name);

/** One line for each person, who may have used many emails under one name. */
function contributorsOf({ people, agents }: Count): Contributors {
	const named: Tally = new Map();
	for (const [email, { name, changes }] of people) {
		add(named, name.toLowerCase(), name || email || '(no name)', null, changes);
	}
	return {
		people: [...named.values()].sort(byChanges),
		agents: [...agents.values()].sort(byChanges)
	};
}

/**
 * The contributors of a repository at the changeset `at`; null if they can't be known. It never
 * throws: a page is whole without them.
 */
export async function contributorsOfRepository(
	c: Clients,
	repo: string,
	at: Uint8Array,
	patience = PATIENCE_MS
): Promise<Contributors | 'counting' | null> {
	const key = `${repo} ${toHex(at)}`;
	let counting = running.get(key);
	if (!counting) {
		counting = countAt(c, repo, at).finally(() => running.delete(key));
		running.set(key, counting);
	}
	const known = counting.then(contributorsOf).catch((thrown: unknown) => {
		console.error(`the contributors of ${repo} are not known:`, thrown);
		return null;
	});
	let timer: NodeJS.Timeout | undefined;
	const late = new Promise<'late'>((done) => {
		timer = setTimeout(() => done('late'), patience);
	});
	const first = await Promise.race([known, late]);
	clearTimeout(timer);
	if (first !== 'late') return first;
	const last = counted.get(repo);
	return last ? contributorsOf(last) : 'counting';
}
