/**
 * The repositories made on the forge. They are found for who asks: one they can't read is
 * answered as one that isn't there.
 */

import { Code, ConnectError } from '@connectrpc/connect';
import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { Reason } from '../gen/forge/accounts/v1/accounts_pb.js';
import { href, parseLocation, type Location } from '../paths';
import type { MadeRepository, ThrownRepository } from '../people';
import { asCaller, broken, field, refusal, refused, repositories, signedInOnly } from './accounts';
import { config } from './config';
import { keepOpened, openedNamed } from './opened';

/** How many repositories a list shows at once: each asks the Urd server for its latest change. */
const LISTED = 24;

/** `/owner/name` and what follows, still percent-encoded. */
const MADE = /^\/([a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*)(\/.*)?$/;

/** A backend older than the repositories it makes. */
const older = (thrown: unknown) =>
	thrown instanceof ConnectError && thrown.code === Code.Unimplemented;

/**
 * The page a URL names: of a repository of the configuration, or of one made here that the
 * reader may open. Null if it names none. A name a repository had leads to the one it has.
 */
export async function locate(event: RequestEvent): Promise<Location | null> {
	const { pathname, search } = event.url;
	const configured = parseLocation(
		pathname,
		config().repositories.map((r) => r.name)
	);
	if (configured || config().backend === null) return configured;
	const [, name, rest = ''] = MADE.exec(pathname) ?? [];
	if (name === undefined) return null;
	let answer;
	try {
		answer = await repositories().open({ name }, asCaller(event));
	} catch (thrown) {
		if (refusal(thrown) === Reason.NO_REPOSITORY || older(thrown)) return null;
		broken(thrown);
	}
	if (answer.movedTo !== '') {
		// Not for ever: another repository may take the name. The form of a page follows too.
		redirect(307, href({ repo: answer.movedTo, view: 'home' }) + rest + search);
	}
	return keepOpened(answer) ? parseLocation(pathname, [name]) : null;
}

/** A page of the repositories made here that the reader may open, by name. */
export async function madeRepositories(event: RequestEvent, owner = '', query = '') {
	const none = { made: [] as MadeRepository[], next: null as string | null };
	if (config().backend === null) return none;
	const after = event.url.searchParams.get('after') ?? undefined;
	try {
		const answer = await repositories().list(
			{ owner, query, after, limit: LISTED },
			asCaller(event)
		);
		const made = answer.repositories.flatMap((of) => keepOpened(of) ?? []);
		return { made, next: answer.more ? (made.at(-1)?.name ?? null) : null };
	} catch (thrown) {
		// The repositories of the configuration are shown without.
		if (!older(thrown)) console.error('the repositories made here are not known:', thrown);
		return none;
	}
}

/** Who the one signed in may make a repository for; none if this forge makes none. */
export async function makersOf(event: RequestEvent): Promise<string[]> {
	if (event.locals.account === null) return [];
	try {
		return (await repositories().makers({}, asCaller(event))).owners;
	} catch (thrown) {
		if (older(thrown)) return [];
		broken(thrown);
	}
}

/** The page of the settings of a repository, for its owner; there is none for anyone else. */
export function settingsPage(event: RequestEvent, repo: string) {
	signedInOnly(event);
	const made = openedNamed(repo)?.repository;
	if (!made?.changeable) error(404, { message: 'There is no page here.' });
	return { kind: 'settings' as const, repo, made, done: event.url.searchParams.get('done') };
}
export type SettingsPage = ReturnType<typeof settingsPage>;

/** The settings again, after one of their forms. */
function again(repo: string, done: string): never {
	redirect(303, `${href({ repo, view: 'settings' })}?done=${done}`);
}

/** Changes what a repository is said to be, and who reads it. */
export async function change(event: RequestEvent, repo: string) {
	signedInOnly(event);
	const form = await event.request.formData();
	const [description, reads] = [field(form, 'about'), field(form, 'reads')];
	if (reads !== 'anyone' && reads !== 'owner') {
		error(400, { message: 'This form says no one who reads it.' });
	}
	try {
		await repositories().change(
			{ repository: repo, description, public: reads === 'anyone' },
			asCaller(event)
		);
	} catch (thrown) {
		return refused(event, 'change', thrown, { about: description, reads });
	}
	again(repo, 'changed');
}

/** Gives a repository another name. */
export async function rename(event: RequestEvent, repo: string) {
	signedInOnly(event);
	const name = field(await event.request.formData(), 'name').trim();
	let now: string;
	try {
		now = (await repositories().rename({ repository: repo, name }, asCaller(event))).name;
	} catch (thrown) {
		return refused(event, 'rename', thrown, { name });
	}
	again(now, 'renamed');
}

/** Puts a repository in the trash. */
export async function remove(event: RequestEvent, repo: string) {
	signedInOnly(event);
	try {
		await repositories().delete({ repository: repo }, asCaller(event));
	} catch (thrown) {
		return refused(event, 'remove', thrown);
	}
	redirect(303, '/~trash');
}

/** What the one signed in can take back from the trash. */
export async function trashed(event: RequestEvent): Promise<ThrownRepository[]> {
	signedInOnly(event);
	try {
		const answer = await repositories().trash({}, asCaller(event));
		return answer.repositories.map((of) => ({
			name: of.name,
			deleted: Number(of.deleted ?? 0n) / 1000,
			purged: Number(of.purged ?? 0n) / 1000
		}));
	} catch (thrown) {
		if (older(thrown)) return [];
		broken(thrown);
	}
}
