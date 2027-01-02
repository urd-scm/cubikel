import type { RequestEvent } from '@sveltejs/kit';
import { config } from '#lib/server/config.ts';
import { pictures } from '#lib/server/pictures.ts';
import { makersOf } from '#lib/server/repositories.ts';
import type { LayoutServerLoad } from './$types';

// Pages are rendered on the server and need no script of SvelteKit's: none is sent.
export const csr = false;

function liveness({ locals, url }: RequestEvent): 'stream' | 'now-and-then' | undefined {
	// The answer to a form is of that form: read again, the page would not have it.
	if (url.search.startsWith('?/') || locals.unlocated || locals.location?.view === 'settings') {
		return undefined;
	}
	if (locals.location) return 'stream';
	return url.pathname.startsWith('/~') ? undefined : 'now-and-then';
}

export const load: LayoutServerLoad = async (event) => ({
	theme: event.locals.theme,
	/** When the page was made, and how it is kept up to date while it is read. */
	at: event.locals.at,
	live: liveness(event),
	account: event.locals.account,
	/** Whether who is signed in may make repositories. */
	makesRepositories: (await makersOf(event).catch(() => [])).length > 0,
	/** The picture of each person and organization that has one. */
	pictures: await pictures(),
	/** Whether this forge has accounts. */
	accounts: config().backend !== null
});
