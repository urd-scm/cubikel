/** People as the pages show them, and what their forms send. */

/** An account, as its person or an admin sees it. */
export interface Person {
	/** What Urd knows them by. */
	name: string;
	/** The name they are shown with; empty for `name`. */
	displayName: string;
	/** Only they and the admins see it. Empty for an account that has none yet. */
	email: string;
	admin: boolean;
	/** When the account was made, in seconds since the epoch. */
	made: number;
	/** When it was disabled, or null. */
	disabled: number | null;
	/** Whether they have chosen a password. */
	hasPassword: boolean;
}

/** Something that was done to an account or a setting. */
export interface Happened {
	id: string;
	/** In seconds since the epoch. */
	at: number;
	/** The name of who did it; null for what was done on the forge's own machine. */
	by: string | null;
	/** The account it was done to, or null. */
	account: string | null;
	/** The organization or the repository it was done to, or null. */
	subject: string | null;
	what: string;
}

/** A member of an organization, or an organization of a person. */
export interface Membership {
	name: string;
	displayName: string;
	/** Whether the member runs the organization. */
	owner: boolean;
}

/** What anyone sees of a person or an organization. */
export interface Profile {
	name: string;
	organization: boolean;
	/** Empty for `name`. */
	displayName: string;
	about: string;
	/** In seconds since the epoch. */
	made: number;
	memberships: Membership[];
	/** The names of its repositories. */
	repositories: string[];
	/** Whether who is signed in may change it. */
	changeable: boolean;
	/** The ids of the pictures it chose, beside its name and at the top of its page; or empty. */
	picture: string;
	banner: string;
}

/** The name someone chose to be shown with, if it isn't their name anyway. */
export const otherName = (of: { name: string; displayName: string }) =>
	of.displayName === of.name ? '' : of.displayName;

/** Where the pictures are. */
export const PICTURE_PREFIX = '/~picture/';
export const pictureAt = (id: string) => PICTURE_PREFIX + id;

/** A place where someone is signed in. */
export interface Place {
	id: string;
	/** The browser, in words. */
	browser: string;
	made: number;
	used: number;
	/** Whether it is the one that asks. */
	current: boolean;
}

/** Where a form leads back to: a path of this site only, never `//elsewhere`. */
export function pathBack(back: unknown): string {
	if (typeof back !== 'string' || !/^\/(?![/\\])/.test(back)) return '/';
	// A browser drops these, and could then read another address.
	return /[\t\n\r]/.test(back) ? '/' : back;
}

const BROWSERS: [RegExp, string][] = [
	[/\bEdg(e|A|iOS)?\//, 'Edge'],
	[/\bOPR\//, 'Opera'],
	[/\b(Firefox|FxiOS)\//, 'Firefox'],
	[/\b(Chrome|CriOS|Chromium)\//, 'Chrome'],
	[/\bSafari\//, 'Safari']
];
const SYSTEMS: [RegExp, string][] = [
	[/\biPhone\b/, 'iPhone'],
	[/\biPad\b/, 'iPad'],
	[/\bAndroid\b/, 'Android'],
	[/\bWindows\b/, 'Windows'],
	[/\bMac OS X\b/, 'macOS'],
	[/\bLinux\b/, 'Linux']
];

/** A browser in words, from what it says it is: `Firefox on Linux`. */
export function browserName(agent: string): string {
	const find = (list: [RegExp, string][]) => list.find(([sign]) => sign.test(agent))?.[1];
	const browser = find(BROWSERS);
	const system = find(SYSTEMS);
	if (browser && system) return `${browser} on ${system}`;
	return browser ?? system ?? 'Unknown browser';
}

/** A repository made on the forge, as who reads it sees it. */
export interface MadeRepository {
	/** `owner/name`. */
	name: string;
	owner: string;
	description: string;
	/** Whether anyone reads it, or its owner alone. */
	public: boolean;
	/** Whether the reader is its owner. */
	changeable: boolean;
}

/** A repository in the trash. */
export interface ThrownRepository {
	name: string;
	/** When it was put there, and when it is deleted for good, in seconds since the epoch. */
	deleted: number;
	purged: number;
}
