import { config } from '#lib/server/config.ts';
import type { LayoutServerLoad } from './$types';

// Pages are rendered on the server and need no script of SvelteKit's: none is sent.
export const csr = false;

export const load: LayoutServerLoad = ({ locals }) => ({
	theme: locals.theme,
	account: locals.account,
	/** Whether this forge has accounts. */
	accounts: config().backend !== null,
	repositories: config().repositories
});
