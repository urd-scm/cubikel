import { redirect } from '@sveltejs/kit';
import { pathBack } from '#lib/people.ts';
import {
	accounts,
	asCaller,
	asNewcomer,
	broken,
	dropSession,
	field,
	keepSession,
	refused
} from '#lib/server/accounts.ts';
import { SignUpPolicy } from '#lib/gen/forge/accounts/v1/accounts_pb.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals }) => {
	const back = pathBack(url.searchParams.get('back'));
	const instance = await accounts().instance({}).catch(broken);
	if (locals.account) redirect(303, back);
	if (instance.empty) redirect(303, '/~sign-up');
	return { back, open: instance.signUp === SignUpPolicy.ANYONE };
};

export const actions: Actions = {
	in: async (event) => {
		const form = await event.request.formData();
		const back = pathBack(form.get('back'));
		const name = field(form, 'name').trim();
		try {
			const { session } = await accounts().signIn(
				{ name, password: field(form, 'password') },
				asNewcomer(event)
			);
			keepSession(event, session);
		} catch (thrown) {
			return refused(event, 'in', thrown, { name, back });
		}
		redirect(303, back);
	},
	out: async (event) => {
		// Signed out here even if the backend doesn't answer.
		dropSession(event);
		await accounts().signOut({}, asCaller(event)).catch(broken);
		redirect(303, '/');
	}
};
