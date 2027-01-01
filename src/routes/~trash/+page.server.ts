import { asCaller, field, refused, repositories, signedInOnly } from '#lib/server/accounts.ts';
import { trashed } from '#lib/server/repositories.ts';
import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => ({
	thrown: await trashed(event),
	gone: event.url.searchParams.get('gone'),
	now: Date.now() / 1000
});

export const actions: Actions = {
	restore: async (event) => {
		signedInOnly(event);
		const repository = field(await event.request.formData(), 'repository');
		try {
			await repositories().restore({ repository }, asCaller(event));
		} catch (thrown) {
			return refused(event, 'restore', thrown, { repository });
		}
		redirect(303, `/${repository}`);
	},
	purge: async (event) => {
		signedInOnly(event);
		const form = await event.request.formData();
		const [repository, confirm] = [field(form, 'repository'), field(form, 'confirm').trim()];
		try {
			await repositories().purge({ repository, confirm }, asCaller(event));
		} catch (thrown) {
			return refused(event, 'purge', thrown, { repository, confirm });
		}
		redirect(303, `/~trash?gone=${encodeURIComponent(repository)}`);
	}
};
