/** People as the pages show them, and what their forms send. */

/** An account, as its person or an admin sees it. */
export interface Person {
	/** What Urd knows them by. */
	name: string;
	/** The name they are shown with; empty for `name`. */
	displayName: string;
	admin: boolean;
	/** When the account was made, in seconds since the epoch. */
	made: number;
	/** When it was disabled, or null. */
	disabled: number | null;
	/** Whether they have chosen a password. */
	hasPassword: boolean;
}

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
