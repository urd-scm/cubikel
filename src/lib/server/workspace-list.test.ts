import { describe, expect, it } from 'vitest';
import type { Clients } from './urd';
import { latestWorkspaces } from './workspace-list';

/** A server with workspaces `w0000`, `w0001`…, each moved a second after the one before. */
function serverOf(count: number) {
	const all = Array.from({ length: count }, (_, i) => ({
		name: `w${String(i).padStart(4, '0')}`,
		workspace: { head: new Uint8Array(32), owner: 'alice', moved: BigInt(i * 1000) }
	}));
	const none = { name: 'default', workspace: {} };
	const workspaces = ({ after, limit }: { after?: string; limit: bigint }) => {
		const rest = [none, ...all].filter(({ name }) => after === undefined || name > after);
		return Promise.resolve({
			workspaces: rest.slice(0, Number(limit)),
			more: rest.length > Number(limit)
		});
	};
	return { repo: { workspaces } } as unknown as Clients;
}

describe('latestWorkspaces', () => {
	it('gives the last to move, over every page, and counts them', async () => {
		const found = await latestWorkspaces(serverOf(450), 2);
		expect(found).toEqual({
			latest: [
				{ name: 'w0449', owner: 'alice', moved: 449 },
				{ name: 'w0448', owner: 'alice', moved: 448 }
			],
			count: 450,
			more: false
		});
	});

	it('leaves out the one without a changeset, and stops at a bound', async () => {
		expect(await latestWorkspaces(serverOf(0), 5)).toEqual({ latest: [], count: 0, more: false });
		const many = await latestWorkspaces(serverOf(3000), 5);
		expect(many).toMatchObject({ count: 999, more: true });
	});
});
