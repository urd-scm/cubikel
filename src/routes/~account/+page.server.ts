import { browserName, type Place } from '#lib/people.ts';
import {
	accounts,
	asCaller,
	broken,
	field,
	owners,
	refused,
	signedInOnly
} from '#lib/server/accounts.ts';
import { changePicture } from '#lib/server/pictures.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const me = signedInOnly(event);
	const [{ sessions }, { profile }] = await Promise.all([
		accounts().sessions({}, asCaller(event)),
		owners().profile({ name: me.name }, asCaller(event))
	]).catch(broken);
	const places = sessions.map((session): Place => ({
		id: String(session.id),
		browser: browserName(session.agent),
		made: Number(session.made) / 1000,
		used: Number(session.used) / 1000,
		current: session.current
	}));
	return {
		me,
		about: profile?.about ?? '',
		picture: profile?.picture ?? '',
		banner: profile?.banner ?? '',
		places,
		now: Date.now() / 1000
	};
};

export const actions: Actions = {
	name: async (event) => {
		const me = signedInOnly(event);
		const form = await event.request.formData();
		const displayName = field(form, 'display-name');
		const about = field(form, 'about');
		try {
			await owners().setProfile({ name: me.name, displayName, about }, asCaller(event));
			// The page is drawn with what was just changed.
			me.displayName = displayName.trim();
		} catch (thrown) {
			return refused(event, 'name', thrown, { 'display-name': displayName, about });
		}
		return { done: 'name' };
	},
	picture: (event) => changePicture(event, signedInOnly(event).name),
	email: async (event) => {
		const me = signedInOnly(event);
		const form = await event.request.formData();
		const email = field(form, 'email').trim();
		try {
			await accounts().changeEmail({ email, current: field(form, 'current') }, asCaller(event));
			me.email = email;
		} catch (thrown) {
			return refused(event, 'email', thrown, { email });
		}
		return { done: 'email' };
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
