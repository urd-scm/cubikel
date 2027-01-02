/**
 * The forge's way to its backend, which has the accounts, and the cookie that holds the
 * session of who is signed in.
 *
 * The token of a session goes from the backend to the cookie, which no script reads, and
 * back: a page never holds it.
 */

import {
	Code,
	ConnectError,
	createClient,
	type CallOptions,
	type Client
} from '@connectrpc/connect';
import { createConnectTransport } from '@connectrpc/connect-node';
import { error, fail, redirect, type ActionFailure, type RequestEvent } from '@sveltejs/kit';
import {
	Accounts,
	Reason,
	RefusalSchema,
	type Account,
	type Event,
	type NewSession
} from '../gen/forge/accounts/v1/accounts_pb.js';
import { Owners } from '../gen/forge/accounts/v1/owners_pb.js';
import { Repositories } from '../gen/forge/repositories/v1/repositories_pb.js';
import { Reviews } from '../gen/forge/reviews/v1/reviews_pb.js';
import { Live } from '../gen/forge/live/v1/live_pb.js';
import type { Happened, Person } from '../people';
import { config } from './config';

/** The longest a call may take: a password takes tens of milliseconds, and may wait its turn. */
const CALL_TIMEOUT_MS = 10_000;

let clients: {
	accounts: Client<typeof Accounts>;
	owners: Client<typeof Owners>;
	repositories: Client<typeof Repositories>;
	reviews: Client<typeof Reviews>;
	live: Client<typeof Live>;
} | null = null;

/** The clients of the backend. A forge without one has no page about accounts. */
function backend() {
	const { backend } = config();
	if (backend === null) error(404, { message: 'This forge has no accounts.' });
	if (!clients) {
		const transport = createConnectTransport({
			baseUrl: backend,
			httpVersion: '2',
			useBinaryFormat: true,
			defaultTimeoutMs: CALL_TIMEOUT_MS
		});
		clients = {
			accounts: createClient(Accounts, transport),
			owners: createClient(Owners, transport),
			repositories: createClient(Repositories, transport),
			reviews: createClient(Reviews, transport),
			live: createClient(Live, transport)
		};
	}
	return clients;
}

export const accounts = () => backend().accounts;
export const owners = () => backend().owners;
export const repositories = () => backend().repositories;
export const reviews = () => backend().reviews;
export const live = () => backend().live;

/**
 * The name of the cookie. Over HTTPS its prefix makes browsers refuse one that another site of
 * the same domain would set.
 */
function cookieName(url: URL): string {
	return url.protocol === 'https:' ? '__Host-session' : 'session';
}

/** Calls the backend for who is signed in. */
export function asCaller(event: RequestEvent): CallOptions {
	const token = event.cookies.get(cookieName(event.url));
	return { headers: token ? { authorization: `Bearer ${token}` } : {} };
}

/** Calls it for someone who signs in: it counts tries by address, and names their browser. */
export function asNewcomer(event: RequestEvent): CallOptions {
	// A header holds ASCII only.
	const agent = (event.request.headers.get('user-agent') ?? '').replace(/[^\x20-\x7e]/g, '');
	return {
		headers: { 'forge-client-address': event.getClientAddress(), 'forge-client-agent': agent }
	};
}

/** Keeps the session just made in the browser. */
export function keepSession(event: RequestEvent, session: NewSession | undefined) {
	if (!session) throw new Error('the backend made no session');
	event.cookies.set(cookieName(event.url), session.token, {
		path: '/',
		httpOnly: true,
		secure: event.url.protocol === 'https:',
		sameSite: 'lax',
		// The backend says when it ends, later each time it is used. This only keeps the cookie.
		maxAge: 400 * 86400
	});
}

export function dropSession(event: RequestEvent) {
	event.cookies.delete(cookieName(event.url), {
		path: '/',
		secure: event.url.protocol === 'https:'
	});
}

export function person(account: Account | undefined): Person {
	if (!account) throw new Error('the backend gave no account');
	return {
		name: account.name,
		displayName: account.displayName,
		email: account.email,
		admin: account.admin,
		made: Number(account.made) / 1000,
		disabled: account.disabled === undefined ? null : Number(account.disabled) / 1000,
		hasPassword: account.hasPassword
	};
}

export function happened(event: Event): Happened {
	return {
		id: String(event.id),
		at: Number(event.at) / 1000,
		by: event.by ?? null,
		account: event.account ?? null,
		subject: event.subject ?? null,
		what: event.what
	};
}

/** Why the backend refused a call, or null if it failed otherwise. */
export function refusal(thrown: unknown): Reason | null {
	if (!(thrown instanceof ConnectError)) return null;
	return thrown.findDetails(RefusalSchema)[0]?.reason ?? null;
}

/**
 * Who is signed in, or null. The pages that only show must show while the backend doesn't
 * answer: then no one is.
 */
export async function signedIn(event: RequestEvent): Promise<Person | null> {
	if (config().backend === null || !event.cookies.get(cookieName(event.url))) return null;
	try {
		const { account } = await accounts().me({}, asCaller(event));
		return person(account);
	} catch (thrown) {
		if (refusal(thrown) === Reason.NOT_SIGNED_IN) dropSession(event);
		else console.error('the backend of the forge failed:', thrown);
		return null;
	}
}

/** Who is signed in; anyone else is sent to sign in, then back. */
export function signedInOnly(event: RequestEvent): Person {
	accounts();
	if (event.locals.account) return event.locals.account;
	redirect(303, `/~sign-in?back=${encodeURIComponent(event.url.pathname)}`);
}

/** The admin who is signed in. */
export function adminOnly(event: RequestEvent): Person {
	const account = signedInOnly(event);
	if (!account.admin) error(403, { message: 'Only an admin of this forge sees this page.' });
	return account;
}

/** Fails a page: the backend doesn't answer, or something is broken. */
export function broken(thrown: unknown): never {
	console.error('the backend of the forge failed:', thrown);
	const away =
		thrown instanceof ConnectError &&
		[Code.Unavailable, Code.DeadlineExceeded, Code.Aborted].includes(thrown.code);
	error(away ? 503 : 500, {
		message: away ? 'Accounts are away for the moment.' : 'Something broke in this forge.',
		hint: 'Repositories can still be read. Try again in a minute.'
	});
}

/** What a form shows when it is refused: why, and which field it is about. */
export interface Problem {
	/** The form, by the name of its action. */
	form: string;
	field: string | null;
	message: string;
	/** What was typed, passwords aside, to be typed no more. */
	typed: Record<string, string>;
}

const FIELDS: Partial<Record<Reason, string>> = {
	[Reason.BAD_NAME]: 'name',
	[Reason.NAME_TAKEN]: 'name',
	[Reason.BAD_PASSWORD]: 'password',
	[Reason.BAD_DISPLAY_NAME]: 'display-name',
	[Reason.BAD_ABOUT]: 'about',
	[Reason.BAD_EMAIL]: 'email',
	[Reason.EMAIL_TAKEN]: 'email',
	[Reason.NO_ACCOUNT]: 'name',
	[Reason.NO_OWNER]: 'owner',
	[Reason.WRONG_CODE]: 'code',
	[Reason.BAD_TITLE]: 'title',
	[Reason.BAD_MESSAGE]: 'message',
	[Reason.NOT_CONFIRMED]: 'confirm'
};

/** Answers a form whose call was refused. A session that ended leads to signing in. */
export function refused(
	event: RequestEvent,
	form: string,
	thrown: unknown,
	typed: Record<string, string> = {}
): ActionFailure<{ problem: Problem }> {
	const reason = refusal(thrown);
	if (reason === null) broken(thrown);
	if (reason === Reason.NOT_SIGNED_IN) {
		redirect(303, `/~sign-in?back=${encodeURIComponent(event.url.pathname)}`);
	}
	const message = (thrown as ConnectError).rawMessage;
	const status = reason === Reason.TOO_MANY_TRIES ? 429 : 400;
	return fail(status, { problem: { form, field: FIELDS[reason] ?? null, message, typed } });
}

/** A field of a form, as text. */
export function field(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
}
