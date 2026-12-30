import { SignUpPolicy } from '#lib/gen/forge/accounts/v1/accounts_pb.js';
import { accounts, adminOnly, asCaller, broken, field, refused } from '#lib/server/accounts.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	adminOnly(event);
	const instance = await accounts().instance({}).catch(broken);
	return { open: instance.signUp === SignUpPolicy.ANYONE, fixed: instance.signUpFixed };
};

export const actions: Actions = {
	open: async (event) => {
		const open = field(await event.request.formData(), 'to') === 'anyone';
		try {
			const signUp = open ? SignUpPolicy.ANYONE : SignUpPolicy.ADMINS;
			await accounts().setSignUp({ signUp }, asCaller(event));
			return { done: open ? 'Anyone can make an account now.' : 'Only admins make accounts now.' };
		} catch (thrown) {
			return refused(event, 'open', thrown);
		}
	}
};
