import { describe, expect, it } from 'vitest';
import { mainFirst, namesRevision, revisionLabel } from './revisions';

describe('revisionLabel', () => {
	it('shows an id short, a tag as one, and a name as it is', () => {
		expect(revisionLabel('a'.repeat(64))).toBe('a'.repeat(12));
		expect(revisionLabel('tag#v1.0')).toBe('tag v1.0');
		expect(revisionLabel(`workspace#upload#${'a'.repeat(64)}`)).toBe(`${'a'.repeat(12)} in upload`);
		expect(revisionLabel('main')).toBe('main');
		expect(revisionLabel('ref#cafe')).toBe('ref cafe');
		expect(revisionLabel('git#1a2b')).toBe('git#1a2b');
		expect(revisionLabel('main~2')).toBe('main~2');
	});
});

describe('namesRevision', () => {
	const refs = [
		{ name: 'main', rev: 'main' },
		{ name: 'both', rev: 'ref#both' }
	];
	it('finds a ref by its name or in full', () => {
		expect(namesRevision(refs, 'main', refs[0], 'ref')).toBe(true);
		expect(namesRevision(refs, 'ref#main', refs[0], 'ref')).toBe(true);
		expect(namesRevision(refs, 'ref#both', refs[1], 'ref')).toBe(true);
		expect(namesRevision(refs, 'main~1', refs[0], 'ref')).toBe(false);
	});
	it('finds a tag by its name alone only when no ref has it', () => {
		const v1 = { name: 'v1.0', rev: 'tag#v1.0' };
		const both = { name: 'both', rev: 'tag#both' };
		expect(namesRevision(refs, 'tag#v1.0', v1, 'tag')).toBe(true);
		expect(namesRevision(refs, 'v1.0', v1, 'tag')).toBe(true);
		expect(namesRevision(refs, 'both', both, 'tag')).toBe(false);
		expect(namesRevision(refs, 'ref#both', both, 'tag')).toBe(false);
	});
});

describe('mainFirst', () => {
	it('puts main before the others, once, and keeps to the limit', () => {
		expect(mainFirst(['a', 'main', 'z'], true, 3)).toEqual(['main', 'a', 'z']);
		expect(mainFirst(['a', 'b', 'c'], true, 3)).toEqual(['main', 'a', 'b']);
		expect(mainFirst(['a', 'b'], false, 3)).toEqual(['a', 'b']);
	});
});
