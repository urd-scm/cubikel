import type { ThreadView } from './threads';

/** What a review still needs to land, as its page shows it. */

/** An approval, or a check. */
export interface VouchView {
	by: string;
	/** The agent that gave it for them, as `family version`; null for the person. */
	agent: string | null;
	/** In seconds since the epoch. */
	made: number;
	/** Why it doesn't count; null if it does. */
	discounted: string | null;
	kind: string;
}

export interface ChangeView {
	/** The id of its changeset, in hex. */
	id: string;
	summary: string;
	/** How many approvals it needs: 0 if the rules ask none. */
	needed: number;
	counted: number;
	approvals: VouchView[];
	/** Whether the reader approved it. */
	approved: boolean;
}

export interface LandingView {
	version: number;
	/** The oldest first, as they land. */
	changes: ChangeView[];
	more: boolean;
	/** The check the ref needs of what it would become. */
	tested: string | null;
	checks: VouchView[];
	squash: boolean;
	approvable: boolean;
	landable: boolean;
}

/** An agent's model, `provider,family,version`, as people say it. */
export function agentName(model: string): string {
	const [, family, version] = model.split(',');
	return family && version ? `${family} ${version}` : model;
}

/** How many of the changes that need approvals have them. */
export function approvedOf({ changes }: LandingView): { needing: number; done: number } {
	const needing = changes.filter((change) => change.needed > 0);
	return {
		needing: needing.length,
		done: needing.filter((change) => change.counted >= change.needed).length
	};
}

/** Who did something for a review: people, its author first, then the agents that approved. */
export function tookPart(author: string, threads: ThreadView[], landing: LandingView | null) {
	const people = new Set([author]);
	const agents = new Set<string>();
	for (const { comments } of threads) for (const comment of comments) people.add(comment.author);
	for (const { approvals } of landing?.changes ?? []) {
		for (const { by, agent } of approvals) {
			if (agent === null) people.add(by);
			else agents.add(agent);
		}
	}
	return [
		...[...people].map((name) => ({ name, kind: 'person' as const })),
		...[...agents].map((name) => ({ name, kind: 'agent' as const }))
	];
}
