// Types SvelteKit reads for the whole app.
declare global {
	namespace App {
		interface Error {
			message: string;
			/** What would help, for a person. */
			hint?: string;
			/** Pages the reader may have meant, for a revision that names several. */
			choices?: { label: string; href: string }[];
		}
		interface PageData {
			/** The id of the picture beside each name that has one. */
			pictures?: ReadonlyMap<string, string>;
		}
		interface Locals {
			/** When the request came. */
			at: number;
			/** The colour scheme a person chose, or none to follow their system. */
			theme: 'light' | 'dark' | null;
			/** The account of who is signed in, or none. */
			account: import('#lib/people.ts').Person | null;
			/** The page of a repository the URL names, if the reader may open it; or none. */
			location: import('#lib/paths.ts').Location | null;
			/** Why that can't be known. */
			unlocated?: import('@sveltejs/kit').HttpError;
		}
	}
}

export {};
