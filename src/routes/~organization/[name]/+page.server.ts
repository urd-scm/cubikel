import { error, redirect } from '@sveltejs/kit';
import { asCaller, field, owners, refused, signedInOnly } from '#lib/server/accounts.ts';
import { changePicture } from '#lib/server/pictures.ts';
import { profileNamed } from '#lib/server/owners.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	signedInOnly(event);
	const profile = await profileNamed(event, event.params.name);
	if (!profile?.organization) error(404, { message: 'There is no organization here.' });
	if (!profile.changeable) {
		error(403, { message: `Only an owner of ${profile.name} sees this page.` });
	}
	return { profile };
};

export const actions: Actions = {
	profile: async (event) => {
		const form = await event.request.formData();
		const displayName = field(form, 'display-name');
		const about = field(form, 'about');
		try {
			const { name } = event.params;
			await owners().setProfile({ name, displayName, about }, asCaller(event));
		} catch (thrown) {
			return refused(event, 'profile', thrown, { 'display-name': displayName, about });
		}
		return { done: 'profile', message: 'Saved.' };
	},
	picture: (event) => changePicture(event, event.params.name),
	delete: async (event) => {
		const me = signedInOnly(event);
		const confirm = field(await event.request.formData(), 'confirm').trim();
		try {
			await owners().deleteOrganization({ name: event.params.name, confirm }, asCaller(event));
		} catch (thrown) {
			return refused(event, 'delete', thrown, { confirm });
		}
		redirect(303, `/${me.name}`);
	},
	member: async (event) => {
		const form = await event.request.formData();
		const name = field(form, 'name').trim();
		const owner = form.get('to') === 'owner';
		try {
			const organization = event.params.name;
			await owners().setMember({ organization, name, owner }, asCaller(event));
		} catch (thrown) {
			return refused(event, form.has('new') ? 'add' : 'member', thrown, { name });
		}
		return { done: 'member', message: `${name} is ${owner ? 'an owner' : 'a member'} now.` };
	},
	remove: async (event) => {
		const me = signedInOnly(event);
		const name = field(await event.request.formData(), 'name');
		const organization = event.params.name;
		try {
			await owners().removeMember({ organization, name }, asCaller(event));
		} catch (thrown) {
			return refused(event, 'member', thrown);
		}
		// Who left no longer sees this page, unless they are an admin of the forge.
		if (name === me.name && !me.admin) redirect(303, `/${organization}`);
		return { done: 'member', message: `${name} is no longer in ${organization}.` };
	}
};
