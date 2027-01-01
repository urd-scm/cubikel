import { error, type RequestEvent } from '@sveltejs/kit';
import type { Location } from '#lib/paths.ts';
import { config } from '#lib/server/config.ts';
import {
	blob,
	changeset,
	contributors,
	go,
	home,
	log,
	refs,
	tags,
	tree
} from '#lib/server/pages.ts';
import { ownersOfRepositories, profileOf } from '#lib/server/owners.ts';
import {
	answer,
	approve,
	ask,
	askPage,
	close,
	comment,
	land,
	openReviews,
	resolve,
	reviewPage,
	reviewsPage,
	withdraw
} from '#lib/server/reviews.ts';
import { openedNamed } from '#lib/server/opened.ts';
import { change, remove, rename, settingsPage } from '#lib/server/repositories.ts';
import { deleteWorkspace, workspacePage, workspacesPage } from '#lib/server/workspaces.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Every page of a repository. Its URL is read by the forge's own grammar, not by the
 * router: a repository's name may hold slashes, and a path may hold names like `tree`.
 */
export const load: PageServerLoad = async (event) => {
	const { url } = event;
	const location = here(event);
	if (!location) {
		// Not a repository: a person or an organization, or nothing.
		const profile = await profileOf(event, url.pathname);
		return {
			description: '',
			owner: null,
			made: null,
			reviews: null,
			now: Date.now() / 1000,
			page: profile
		};
	}
	const made = openedNamed(location.repo)?.repository ?? null;
	const configured = config().repositories.find((r) => r.name === location.repo);
	const description = (made ?? configured)?.description ?? '';
	const now = Date.now() / 1000;
	const [page, owners, reviews] = await Promise.all([
		show(event, location),
		made ? null : ownersOfRepositories(),
		openReviews(event, location.repo)
	]);
	const owner = made?.owner ?? owners?.get(location.repo) ?? null;
	return { description, owner, made, reviews, now, page };
};

/** The page of a repository that is asked for, or that a form was sent from. */
function here(event: RequestEvent): Location | null {
	const { location, unlocated } = event.locals;
	if (unlocated) error(unlocated.status, unlocated.body);
	return location;
}

/** A form of the settings of a repository. */
function ofSettings<T>(act: (event: RequestEvent, repo: string) => Promise<T>) {
	return (event: RequestEvent) => {
		const location = here(event);
		if (location?.view !== 'settings') error(404, { message: 'There is no page here.' });
		return act(event, location.repo);
	};
}

/** A form of the page of a review. */
function ofReview<T>(act: (event: RequestEvent, repo: string, number: number) => Promise<T>) {
	return (event: RequestEvent) => {
		const location = here(event);
		if (location?.view !== 'review') error(404, { message: 'There is no page here.' });
		return act(event, location.repo, location.number);
	};
}

export const actions: Actions = {
	ask: async (event) => {
		const location = here(event);
		if (location?.view !== 'ask') error(404, { message: 'There is no page here.' });
		return ask(event, location.repo);
	},
	close: ofReview(close),
	comment: ofReview(comment),
	answer: ofReview(answer),
	resolve: ofReview(resolve),
	approve: ofReview(approve),
	withdraw: ofReview(withdraw),
	land: ofReview(land),
	change: ofSettings(change),
	rename: ofSettings(rename),
	remove: ofSettings(remove),
	delete: async (event) => {
		const location = here(event);
		if (location?.view !== 'workspace') error(404, { message: 'There is no page here.' });
		return deleteWorkspace(event, location.repo, location.name);
	}
};

/** What a page of a repository shows. */
async function show(event: RequestEvent, location: Location) {
	const { url } = event;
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
		case 'reviews':
			return reviewsPage(event, location.repo);
		case 'review':
			return reviewPage(event, location.repo, location.number);
		case 'ask':
			return askPage(event, location.repo);
		case 'workspaces':
			return workspacesPage(event, location.repo);
		case 'contributors':
			return contributors(location.repo);
		case 'settings':
			return settingsPage(event, location.repo);
		case 'workspace':
			return workspacePage(event, location.repo, location.name);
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
