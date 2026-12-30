import { SignUpPolicy } from '#lib/gen/forge/accounts/v1/accounts_pb.js';
import { accounts, adminOnly, asCaller, broken, happened } from '#lib/server/accounts.ts';
import { config } from '#lib/server/config.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	adminOnly(event);
	const [counts, latest, instance] = await Promise.all([
		accounts().overview({}, asCaller(event)),
		accounts().events({ limit: 6 }, asCaller(event)),
		accounts().instance({})
	]).catch(broken);
	return {
		counts: {
			accounts: Number(counts.accounts),
			admins: Number(counts.admins),
			disabled: Number(counts.disabled),
			waiting: Number(counts.waiting)
		},
		shown: config().repositories.length,
		open: instance.signUp === SignUpPolicy.ANYONE,
		latest: latest.events.map(happened),
		now: Date.now() / 1000
	};
};
