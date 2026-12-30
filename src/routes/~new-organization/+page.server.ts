import { redirect } from '@sveltejs/kit';
import { asCaller, field, owners, refused, signedInOnly } from '#lib/server/accounts.ts';
import { keptProblem, nameKept } from '#lib/server/owners.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => {
	signedInOnly(event);
};

export const actions: Actions = {
	default: async (event) => {
		const { admin } = signedInOnly(event);
		const form = await event.request.formData();
		const name = field(form, 'name').trim();
		const displayName = field(form, 'display-name');
		const typed = { name, 'display-name': displayName };
		if (nameKept(name, admin)) return keptProblem('make', name, typed);
		try {
			await owners().makeOrganization({ name, displayName }, asCaller(event));
		} catch (thrown) {
			return refused(event, 'make', thrown, typed);
		}
		redirect(303, `/~organization/${name}`);
	}
};
