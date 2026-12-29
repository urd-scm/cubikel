import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { pictureOf } from './picture.ts';

const id = (svg: string) => createHash('sha256').update(svg).digest('hex').slice(0, 16);

// People know their repository by its picture: accept a new value here only on purpose.
test('the picture of a repository does not change', () => {
	expect(id(pictureOf('urd'))).toBe('61b7a85b68b0c9de');
	expect(id(pictureOf('team/app'))).toBe('06b6daa47180c064');
});

test('a picture holds neither the name nor what the policy of the pages forbids', () => {
	const svg = pictureOf('<script>alert(1)</script>');
	expect(svg).not.toMatch(/script|alert|style=/);
});
