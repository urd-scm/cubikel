import { error } from '@sveltejs/kit';
import { parseLocation, type Location } from '#lib/paths.ts';
import { config } from '#lib/server/config.ts';
import { blob, changeset, go, home, log, refs, tags, tree } from '#lib/server/pages.ts';
import { ownersOfRepositories, profileOf } from '#lib/server/owners.ts';
import type { PageServerLoad } from './$types';

/**
 * Every page of a repository. Its URL is read by the forge's own grammar, not by the
 * router: a repository's name may hold slashes, and a path may hold names like `tree`.
 */
export const load: PageServerLoad = async (event) => {
	const { url } = event;
	const repositories = config().repositories;
	const location = parseLocation(
		url.pathname,
		repositories.map((r) => r.name)
	);
	if (!location) {
		// Not a repository: a person or an organization, or nothing.
		const profile = await profileOf(event, url.pathname);
		return { description: '', owner: null, now: Date.now() / 1000, page: profile };
	}
	const description = repositories.find((r) => r.name === location.repo)?.description ?? '';
	const now = Date.now() / 1000;
	const [page, owners] = await Promise.all([show(location, url), ownersOfRepositories()]);
	return { description, owner: owners.get(location.repo) ?? null, now, page };
};

/** What a page of a repository shows. */
async function show(location: Location, url: URL) {
	const after = url.searchParams.get('after');
	switch (location.view) {
		case 'home':
			return home(location.repo);
		case 'tree':
			return tree(location, after);
		case 'blob':
			return blob(location, url.searchParams.get('view') === 'code');
		case 'log':
			return log(location, url.searchParams.get('page'));
		case 'changeset':
			return changeset(location, after);
		case 'refs':
			return refs(location.repo, after);
		case 'tags':
			return tags(location.repo, after);
		case 'go':
			return go(location.repo, url.searchParams);
		default:
			// Raw bytes are served before the router (see hooks.server.ts).
			error(404, { message: 'There is no page here.' });
	}
}
