import { accounts, adminOnly, asCaller, broken, happened } from '#lib/server/accounts.ts';
import type { PageServerLoad } from './$types';

const PAGE = 100;

export const load: PageServerLoad = async (event) => {
	adminOnly(event);
	const asked = event.url.searchParams.get('before') ?? '';
	const before = /^\d{1,18}$/.test(asked) ? BigInt(asked) : undefined;
	const page = await accounts().events({ before, limit: PAGE }, asCaller(event)).catch(broken);
	return {
		events: page.events.map(happened),
		first: before === undefined,
		more: page.more,
		now: Date.now() / 1000
	};
};
