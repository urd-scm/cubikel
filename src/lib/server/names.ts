/**
 * The refs and the tags of a repository, the newest first.
 *
 * Urd lists names in their order, as `1.0.0` before `2.0.0`. A reader looks for the latest, so
 * the forge reads every name, and orders them by when the changeset each one names was
 * committed. A changeset never changes, so its date is asked once and kept.
 */

import { toHex, fromHex } from '../hex';
import type { Clients } from './urd';

/** A ref or a tag, with the id of the changeset it names. */
export interface NamedId {
	name: string;
	id: string;
}

export type NameKind = 'refs' | 'tags';

/** The most names ordered by date: past them, they stay in the order of names. */
export const MAX_ORDERED = 5000;
/** The most names asked in a call, and the most changesets. */
const NAMES_AT_ONCE = 1000;
const DATES_AT_ONCE = 250;
/** The most dates kept. */
const KEPT = 100_000;

const dates = new Map<string, number>();

/** A page of names as Urd lists them. */
async function listed(
	c: Clients,
	kind: NameKind,
	after: string | undefined,
	limit: number
): Promise<{ names: NamedId[]; more: boolean }> {
	const request = { after, limit: BigInt(limit) };
	if (kind === 'refs') {
		const { refs, more } = await c.repo.refs(request);
		const names = refs.map((r) => ({
			name: r.name,
			id: toHex(r.ref?.head ?? new Uint8Array())
		}));
		return { names, more };
	}
	const { tags, more } = await c.repo.tagChangesets(request);
	return { names: tags.map((t) => ({ name: t.name, id: toHex(t.changeset) })), more };
}

/** Every name, or null if there are too many to order. */
async function every(c: Clients, kind: NameKind): Promise<NamedId[] | null> {
	const all: NamedId[] = [];
	for (;;) {
		const { names, more } = await listed(c, kind, all.at(-1)?.name, NAMES_AT_ONCE);
		all.push(...names);
		if (!more || names.length === 0) return all;
		if (all.length >= MAX_ORDERED) return null;
	}
}

/** Reads the dates of the changesets that are not known yet. */
async function readDates(c: Clients, names: NamedId[]): Promise<Map<string, number>> {
	const found = new Map<string, number>();
	const missing = new Set<string>();
	for (const { id } of names) {
		const known = dates.get(id);
		if (known === undefined) missing.add(id);
		else found.set(id, known);
	}
	const ids = [...missing].flatMap((id) => fromHex(id) ?? []);
	const groups = Array.from({ length: Math.ceil(ids.length / DATES_AT_ONCE) }, (_, i) =>
		ids.slice(i * DATES_AT_ONCE, (i + 1) * DATES_AT_ONCE)
	);
	const answers = await Promise.all(groups.map((ids) => c.view.changesets({ ids })));
	for (const { changeset } of answers.flatMap((answer) => answer.changesets)) {
		if (!changeset?.id) continue;
		const date = Number(changeset.committer?.time?.seconds ?? 0n);
		found.set(changeset.id.hex, date);
		dates.set(changeset.id.hex, date);
	}
	for (const oldest of dates.keys()) {
		if (dates.size <= KEPT) break;
		dates.delete(oldest);
	}
	return found;
}

/** Of two names at the same date, `v1.10` comes before `v1.9`. */
const byName = new Intl.Collator('en', { numeric: true });

/** The refs or the tags: `main` before all, then the newest first. Null if they are too many. */
async function newestFirst(c: Clients, kind: NameKind): Promise<NamedId[] | null> {
	const names = await every(c, kind);
	if (!names) return null;
	const at = await readDates(c, names);
	const first = (name: string) => (kind === 'refs' && name === 'main' ? 1 : 0);
	return names.sort(
		(a, b) =>
			first(b.name) - first(a.name) ||
			(at.get(b.id) ?? 0) - (at.get(a.id) ?? 0) ||
			byName.compare(b.name, a.name)
	);
}

/** A page of the refs or of the tags, from the one after `after`. */
export async function namesPage(
	c: Clients,
	kind: NameKind,
	limit: number,
	after: string | null = null
): Promise<{ names: NamedId[]; more: boolean }> {
	const all = await newestFirst(c, kind);
	if (!all) return listed(c, kind, after ?? undefined, limit);
	// A name that is gone since the page before starts again.
	const start = after === null ? 0 : all.findIndex(({ name }) => name === after) + 1;
	return { names: all.slice(start, start + limit), more: all.length > start + limit };
}
