import { adminOnly, asCaller, broken, owners } from '#lib/server/accounts.ts';
import type { PageServerLoad } from './$types';

const PAGE = 100;

export const load: PageServerLoad = async (event) => {
	adminOnly(event);
	const after = event.url.searchParams.get('after') ?? undefined;
	const page = await owners().organizations({ after, limit: PAGE }, asCaller(event)).catch(broken);
	return {
		organizations: page.organizations.map((o) => ({
			name: o.name,
			displayName: o.displayName,
			members: Number(o.members),
			repositories: Number(o.repositories)
		})),
		first: after === undefined,
		more: page.more
	};
};
