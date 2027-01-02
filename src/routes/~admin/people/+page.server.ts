import {
	accounts,
	adminOnly,
	asCaller,
	broken,
	field,
	person,
	refused
} from '#lib/server/accounts.ts';
import { keptProblem, nameKept } from '#lib/server/owners.ts';
import type { RequestEvent } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

const PAGE = 100;

export const load: PageServerLoad = async (event) => {
	adminOnly(event);
	// After an action, the page may hold a link that is shown once.
	event.setHeaders({ 'cache-control': 'no-store' });
	const after = event.url.searchParams.get('after') ?? undefined;
	const people = await accounts().people({ after, limit: PAGE }, asCaller(event)).catch(broken);
	return {
		people: people.accounts.map(person),
		after: after ?? null,
		more: people.more,
		now: Date.now() / 1000
	};
};

/** The address to give someone, who chooses their password there. */
function linkTo(event: RequestEvent, name: string, token: string | undefined) {
	if (!token) throw new Error('the backend made no link');
	return { name, url: `${event.url.origin}/~link/${token}` };
}

export const actions: Actions = {
	make: async (event) => {
		const form = await event.request.formData();
		const name = field(form, 'name').trim();
		const email = field(form, 'email').trim();
		if (nameKept(name, true)) return keptProblem('make', name, { name, email });
		try {
			const made = await accounts().makeAccount(
				{ name, email, admin: form.has('admin') },
				asCaller(event)
			);
			return { done: `${name} has an account.`, link: linkTo(event, name, made.link?.token) };
		} catch (thrown) {
			return refused(event, 'make', thrown, { name, email });
		}
	},
	link: async (event) => {
		const name = field(await event.request.formData(), 'name');
		try {
			const { link } = await accounts().makeLink({ name }, asCaller(event));
			return { done: null, link: linkTo(event, name, link?.token) };
		} catch (thrown) {
			return refused(event, 'person', thrown);
		}
	},
	admin: async (event) => {
		const form = await event.request.formData();
		const name = field(form, 'name');
		const admin = form.get('to') === 'yes';
		try {
			await accounts().setAdmin({ name, admin }, asCaller(event));
			return { done: `${name} is ${admin ? 'an admin now' : 'no longer an admin'}.`, link: null };
		} catch (thrown) {
			return refused(event, 'person', thrown);
		}
	},
	disabled: async (event) => {
		const form = await event.request.formData();
		const name = field(form, 'name');
		const disabled = form.get('to') === 'yes';
		try {
			await accounts().setDisabled({ name, disabled }, asCaller(event));
			const done = disabled
				? `${name} is disabled, and signed out everywhere.`
				: `${name} can sign in again.`;
			return { done, link: null };
		} catch (thrown) {
			return refused(event, 'person', thrown);
		}
	}
};
