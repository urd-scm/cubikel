import { error, redirect } from '@sveltejs/kit';
import {
	accounts,
	asNewcomer,
	broken,
	field,
	keepSession,
	refusal,
	refused
} from '#lib/server/accounts.ts';
import { Reason } from '#lib/gen/forge/accounts/v1/accounts_pb.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, setHeaders }) => {
	// The address of this page is a secret, and works once.
	setHeaders({ 'cache-control': 'no-store' });
	try {
		const { name } = await accounts().link({ token: params.token });
		return { name };
	} catch (thrown) {
		if (refusal(thrown) !== Reason.BAD_LINK) broken(thrown);
		error(404, {
			message: "This link doesn't work.",
			hint: 'It was used already, or is more than a day old. Ask an admin of this forge for another.'
		});
	}
};

export const actions: Actions = {
	default: async (event) => {
		const form = await event.request.formData();
		try {
			const { session } = await accounts().useLink(
				{ token: event.params.token, password: field(form, 'password') },
				asNewcomer(event)
			);
			keepSession(event, session);
		} catch (thrown) {
			return refused(event, 'link', thrown);
		}
		redirect(303, '/');
	}
};
