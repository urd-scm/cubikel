import { browserName, type Place } from '#lib/people.ts';
import { accounts, asCaller, broken, field, refused, signedInOnly } from '#lib/server/accounts.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const me = signedInOnly(event);
	const { sessions } = await accounts().sessions({}, asCaller(event)).catch(broken);
	const places = sessions.map((session): Place => ({
		id: String(session.id),
		browser: browserName(session.agent),
		made: Number(session.made) / 1000,
		used: Number(session.used) / 1000,
		current: session.current
	}));
	return { me, places, now: Date.now() / 1000 };
};

export const actions: Actions = {
	name: async (event) => {
		const displayName = field(await event.request.formData(), 'display-name');
		try {
			const { account } = await accounts().setDisplayName({ displayName }, asCaller(event));
			// The page is drawn with what was just changed.
			if (event.locals.account) event.locals.account.displayName = account?.displayName ?? '';
		} catch (thrown) {
			return refused(event, 'name', thrown, { 'display-name': displayName });
		}
		return { done: 'name' };
	},
	password: async (event) => {
		const form = await event.request.formData();
		const request = { current: field(form, 'current'), password: field(form, 'password') };
		try {
			await accounts().changePassword(request, asCaller(event));
		} catch (thrown) {
			return refused(event, 'password', thrown);
		}
		return { done: 'password' };
	},
	end: async (event) => {
		const id = field(await event.request.formData(), 'id');
		try {
			await accounts().endSession({ id: /^\d{1,18}$/.test(id) ? BigInt(id) : 0n }, asCaller(event));
		} catch (thrown) {
			return refused(event, 'end', thrown);
		}
		return { done: 'end' };
	}
};
