import { describe, expect, it } from 'vitest';
import type { ThreadView } from './threads';
import { agentName, approvedOf, tookPart, type ChangeView, type LandingView } from './landing';

describe('agentName', () => {
	it('says a model as people do, and leaves what is not one', () => {
		expect(agentName('acme,large,2.1')).toBe('large 2.1');
		expect(agentName('large')).toBe('large');
	});
});

describe('approvedOf', () => {
	it('counts the changes the rules ask approvals of', () => {
		const change = (needed: number, counted: number) => ({ needed, counted }) as ChangeView;
		const changes = [change(0, 0), change(2, 1), change(1, 1), change(1, 3)];
		expect(approvedOf({ changes } as LandingView)).toEqual({ needing: 3, done: 2 });
	});
});

describe('tookPart', () => {
	it('names each person and agent once, the author first', () => {
		const threads = [{ comments: [{ author: 'bob' }, { author: 'alice' }] }] as ThreadView[];
		const approvals = [
			{ by: 'carol', agent: null },
			{ by: 'carol', agent: 'large 2.1' }
		];
		const landing = { changes: [{ approvals }, { approvals }] } as LandingView;
		expect(tookPart('alice', threads, landing).map(({ name }) => name)).toEqual([
			'alice',
			'bob',
			'carol',
			'large 2.1'
		]);
		expect(tookPart('alice', [], null)).toEqual([{ name: 'alice', kind: 'person' }]);
	});
});
