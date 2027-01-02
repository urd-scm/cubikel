import { fail, redirect } from '@sveltejs/kit';
import { config } from '#lib/server/config.ts';
import { banner } from '#lib/ui/draw.js';
import { changesetView, defaultRevision } from '#lib/server/pages.ts';
import { clients, failure } from '#lib/server/urd.ts';
import { ownersOfRepositories } from '#lib/server/owners.ts';
import { madeRepositories } from '#lib/server/repositories.ts';
import { fromHex } from '#lib/hex.ts';
import { pathBack } from '#lib/people.ts';
import type { ChangesetView } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

/** What the list shows of a repository: its latest changeset, or why it has none. */
interface Latest {
	rev: string | null;
	changeset: ChangesetView | null;
	problem: string | null;
}

async function latest(repo: string): Promise<Latest> {
	const c = clients(repo);
	try {
		const start = await defaultRevision(c);
		if (!start) return { rev: null, changeset: null, problem: null };
		const answer = await c.view.changesets({ ids: [fromHex(start.id) ?? new Uint8Array()] });
		const found = answer.changesets[0]?.changeset;
		return { rev: start.rev, changeset: found ? changesetView(found) : null, problem: null };
	} catch (error) {
		return { rev: null, changeset: null, problem: failure(error, repo).message };
	}
}

/** The most of a search that counts, as the backend says too. */
const MAX_QUERY = 100;

/** Towns already drawn. Each visit sees one of them. */
const towns: string[] = [];
const TOWNS = 12;
function aTown(): string {
	const n = Math.floor(Math.random() * TOWNS);
	return (towns[n] ??= banner(`home ${n} ${Math.random()}`));
}

export const load: PageServerLoad = async (event) => {
	const query = (event.url.searchParams.get('q') ?? '').trim().slice(0, MAX_QUERY);
	const words = query.toLowerCase().split(/\s+/);
	const [owners, { made, next }] = await Promise.all([
		ownersOfRepositories(),
		madeRepositories(event, '', query)
	]);
	// Those of the configuration, then those made here, page after page.
	const configured = event.url.searchParams.has('after') ? [] : config().repositories;
	const repositories = [
		...configured
			.map(({ name, description }) => ({
				name,
				description,
				private: false,
				owner: owners.get(name) ?? null
			}))
			.filter((r) => {
				const said = `${r.name} ${r.owner ?? ''} ${r.description ?? ''}`.toLowerCase();
				return words.every((word) => said.includes(word));
			}),
		...made.map((r) => ({
			name: r.name,
			description: r.description,
			private: !r.public,
			owner: r.owner
		}))
	];
	const found = await Promise.all(repositories.map((r) => latest(r.name)));
	return {
		town: aTown(),
		query,
		repositories: repositories.map((r, i) => ({ ...r, ...found[i] })),
		next
	};
};

export const actions: Actions = {
	/** Keeps the colour scheme a person chose, for a year, and goes back where they were. */
	theme: async ({ request, cookies, url }) => {
		const form = await request.formData();
		const theme = form.get('theme');
		const back = form.get('back');
		if (theme !== 'light' && theme !== 'dark' && theme !== 'system') {
			return fail(400, { message: 'Choose system, light or dark.' });
		}
		if (theme === 'system') {
			cookies.delete('theme', { path: '/' });
		} else {
			cookies.set('theme', theme, {
				path: '/',
				maxAge: 365 * 86400,
				sameSite: 'lax',
				httpOnly: true,
				secure: url.protocol === 'https:'
			});
		}
		redirect(303, pathBack(back));
	}
};
