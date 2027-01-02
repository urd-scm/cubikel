import { redirect } from '@sveltejs/kit';
import { pathBack } from '#lib/people.ts';
import { accounts, asNewcomer, broken, field, keepSession, refused } from '#lib/server/accounts.ts';
import { keptProblem, nameKept } from '#lib/server/owners.ts';
import { SignUpPolicy } from '#lib/gen/forge/accounts/v1/accounts_pb.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals }) => {
	const back = pathBack(url.searchParams.get('back'));
	const instance = await accounts().instance({}).catch(broken);
	if (locals.account) redirect(303, back);
	return {
		back,
		first: instance.empty,
		open: instance.empty || instance.signUp === SignUpPolicy.ANYONE
	};
};

export const actions: Actions = {
	default: async (event) => {
		const form = await event.request.formData();
		const back = pathBack(form.get('back'));
		const name = field(form, 'name').trim();
		const email = field(form, 'email').trim();
		const code = field(form, 'code').trim();
		// Who holds the code runs the forge.
		if (nameKept(name, code !== '')) return keptProblem('up', name, { name, email, code, back });
		try {
			const { session } = await accounts().signUp(
				{ name, email, password: field(form, 'password'), code: code || undefined },
				asNewcomer(event)
			);
			keepSession(event, session);
		} catch (thrown) {
			return refused(event, 'up', thrown, { name, email, code, back });
		}
		redirect(303, back);
	}
};
