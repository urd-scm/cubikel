import { config } from '#lib/server/config.ts';
import { pictures } from '#lib/server/pictures.ts';
import { makersOf } from '#lib/server/repositories.ts';
import type { LayoutServerLoad } from './$types';

// Pages are rendered on the server and need no script of SvelteKit's: none is sent.
export const csr = false;

export const load: LayoutServerLoad = async (event) => ({
	theme: event.locals.theme,
	account: event.locals.account,
	/** Whether who is signed in may make repositories. */
	makesRepositories: (await makersOf(event).catch(() => [])).length > 0,
	/** The picture of each person and organization that has one. */
	pictures: await pictures(),
	/** Whether this forge has accounts. */
	accounts: config().backend !== null
});
