/** The workspaces of a repository with the latest to move first, and how many there are. */

import type { NamedWorkspace } from '../gen/urd/repo/v1/repo_pb.js';
import type { Clients } from './urd';

/** How many workspaces are read at a time. */
const PAGE = 200;
/** The most that are read to know which moved last. */
const READ = 1000;

export interface LatestWorkspaces {
	/** In seconds since the epoch; null if not known. */
	latest: { name: string; owner: string | null; moved: number | null }[];
	count: number;
	/** Whether there are more than were counted: then the latest are of the ones read. */
	more: boolean;
}

/** The workspaces, by name, and whether there are more than are read. */
export async function readWorkspaces(c: Clients) {
	const found: NamedWorkspace[] = [];
	let [after, more, read]: [string | undefined, boolean, number] = [undefined, true, 0];
	while (more && read < READ) {
		const page = await c.repo.workspaces({ after, limit: BigInt(PAGE) });
		// One without a changeset has nothing to show, as the one each repository is made with.
		found.push(...page.workspaces.filter(({ workspace }) => workspace?.head));
		read += page.workspaces.length;
		after = page.workspaces.at(-1)?.name;
		more = page.more && after !== undefined;
	}
	return { found, more };
}

/** The `shown` workspaces that moved last. The server lists them by name alone. */
export async function latestWorkspaces(c: Clients, shown: number): Promise<LatestWorkspaces> {
	const { found, more } = await readWorkspaces(c);
	const latest = found
		.map(({ name, workspace }) => ({
			name,
			owner: workspace?.owner ?? null,
			moved: workspace?.moved === undefined ? null : Number(workspace.moved) / 1000
		}))
		.sort((a, b) => (b.moved ?? 0) - (a.moved ?? 0))
		.slice(0, shown);
	return { latest, count: found.length, more };
}
