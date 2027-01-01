import { error, redirect } from '@sveltejs/kit';
import { asCaller, field, refused, repositories, signedInOnly } from '#lib/server/accounts.ts';
import { makersOf } from '#lib/server/repositories.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	signedInOnly(event);
	const owners = await makersOf(event);
	if (owners.length === 0) error(404, { message: 'This forge makes no repositories.' });
	const asked = event.url.searchParams.get('owner') ?? '';
	return { owners, owner: owners.includes(asked) ? asked : owners[0] };
};

export const actions: Actions = {
	default: async (event) => {
		signedInOnly(event);
		const form = await event.request.formData();
		const [owner, name] = [field(form, 'owner'), field(form, 'name').trim()];
		const [about, reads] = [field(form, 'about'), field(form, 'reads')];
		if (reads !== 'anyone' && reads !== 'owner') {
			error(400, { message: 'This form says no one who reads it.' });
		}
		try {
			await repositories().make(
				{ owner, name, description: about, public: reads === 'anyone' },
				asCaller(event)
			);
		} catch (thrown) {
			return refused(event, 'make', thrown, { owner, name, about, reads });
		}
		redirect(303, `/${owner}/${name}`);
	}
};
