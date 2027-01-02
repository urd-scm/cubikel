/** Who owns the repositories: the profiles of people and organizations. */

import { error, fail, type RequestEvent } from '@sveltejs/kit';
import { Reason } from '../gen/forge/accounts/v1/accounts_pb.js';
import type { Membership as MembershipMessage } from '../gen/forge/accounts/v1/owners_pb.js';
import type { Membership, Profile } from '../people';
import { asCaller, broken, owners, refusal } from './accounts';
import { config } from './config';
import { madeRepositories, makersOf } from './repositories';

/** How long the pages of repositories wait to know an owner. */
const OWNERS_TIMEOUT_MS = 1000;

/** The owner of each repository that has one. Repositories are shown without if it can't be known. */
export async function ownersOfRepositories(): Promise<Map<string, string>> {
	if (config().backend === null) return new Map();
	try {
		const answer = await owners().ownedRepositories({}, { timeoutMs: OWNERS_TIMEOUT_MS });
		return new Map(answer.repositories.map((r) => [r.name, r.owner]));
	} catch (thrown) {
		console.error('the owners of repositories are not known:', thrown);
		return new Map();
	}
}

const membership = (m: MembershipMessage): Membership => ({
	name: m.name,
	displayName: m.displayName,
	owner: m.owner
});

/** A profile, as who is signed in sees it. Null if there is none of this name. */
export async function profileNamed(event: RequestEvent, name: string): Promise<Profile | null> {
	try {
		const { profile } = await owners().profile({ name }, asCaller(event));
		if (!profile) throw new Error('the backend gave no profile');
		return {
			name: profile.name,
			organization: profile.organization,
			displayName: profile.displayName,
			about: profile.about,
			made: Number(profile.made) / 1000,
			memberships: profile.memberships.map(membership),
			repositories: profile.repositories,
			changeable: profile.changeable,
			picture: profile.picture,
			banner: profile.banner
		};
	} catch (thrown) {
		if (refusal(thrown) === Reason.NO_OWNER) return null;
		broken(thrown);
	}
}

/** The page of the person or the organization at `/<name>`. */
export async function profileOf(event: RequestEvent, pathname: string) {
	const name = /^\/([a-z0-9._-]{1,39})\/?$/.exec(pathname)?.[1];
	const profile =
		name === undefined || config().backend === null ? null : await profileNamed(event, name);
	if (!profile) error(404, { message: 'There is no page here.' });
	// Those the forge shows only.
	const configured = config().repositories.filter((r) => profile.repositories.includes(r.name));
	const [{ made, next }, makers] = await Promise.all([
		madeRepositories(event, profile.name),
		makersOf(event)
	]);
	return {
		kind: 'profile' as const,
		profile,
		repositories: [...(event.url.searchParams.has('after') ? [] : configured), ...made].map(
			({ name, description }) => ({
				name,
				description,
				private: made.some((m) => m.name === name && !m.public)
			})
		),
		next,
		/** Whether the reader may make a repository for them. */
		makes: makers.includes(profile.name)
	};
}

/**
 * Whether a repository keeps a name from people and organizations: its page is at the same
 * address. The first part of a longer name (`team` of `team/app`) is only for an admin to
 * give, as who has it would seem to own what is under it.
 */
export function nameKept(name: string, byAdmin: boolean): boolean {
	return config().repositories.some(
		(r) => r.name === name || (!byAdmin && r.name.startsWith(`${name}/`))
	);
}

/** Answers a form that asks for a name a repository keeps. */
export function keptProblem(form: string, name: string, typed: Record<string, string>) {
	const message = `The name ${name} is taken.`;
	return fail(400, { problem: { form, field: 'name', message, typed } });
}
