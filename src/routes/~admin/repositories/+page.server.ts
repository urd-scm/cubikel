import { error } from '@sveltejs/kit';
import {
	accounts,
	adminOnly,
	asCaller,
	broken,
	field,
	owners,
	refused
} from '#lib/server/accounts.ts';
import { config } from '#lib/server/config.ts';
import type { Actions, PageServerLoad } from './$types';

/** How many names are offered while one is typed. */
const OFFERED = 1000;

export const load: PageServerLoad = async (event) => {
	adminOnly(event);
	const [owned, organizations, people] = await Promise.all([
		owners().ownedRepositories({}),
		owners().organizations({ limit: OFFERED }, asCaller(event)),
		accounts().people({ limit: OFFERED }, asCaller(event))
	]).catch(broken);
	const by = new Map(owned.repositories.map((r) => [r.name, r.owner]));
	return {
		shown: config().repositories.map((r) => ({ ...r, owner: by.get(r.name) ?? '' })),
		names: [...organizations.organizations, ...people.accounts].map((owner) => owner.name)
	};
};

export const actions: Actions = {
	default: async (event) => {
		const form = await event.request.formData();
		const repository = field(form, 'repository');
		const owner = field(form, 'owner').trim();
		if (!config().repositories.some((r) => r.name === repository)) {
			error(404, { message: 'This forge shows no such repository.' });
		}
		try {
			await owners().setOwner({ repository, owner: owner || undefined }, asCaller(event));
		} catch (thrown) {
			return refused(event, repository, thrown, { owner });
		}
		return { done: repository };
	}
};
