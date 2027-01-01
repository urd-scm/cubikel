import { describe, expect, it } from 'vitest';
import { parseConfig } from './config';

const json = (value: unknown) => JSON.stringify(value);

describe('the configuration', () => {
	it('reads the server, the token and the repositories', () => {
		expect(
			parseConfig(
				json({
					server: 'http://127.0.0.1:7700',
					token: 'secret',
					repositories: [
						{ name: 'team/urd', serverName: 'urd', description: 'The core' },
						{ name: 'team/app' }
					]
				})
			)
		).toEqual({
			server: 'http://127.0.0.1:7700',
			publicServer: 'http://127.0.0.1:7700',
			token: 'secret',
			repositories: [
				{ name: 'team/urd', serverName: 'urd', description: 'The core' },
				{ name: 'team/app', serverName: 'team/app', description: '' }
			],
			outsideImages: true,
			backend: null
		});
	});

	it('takes the backend, which must be a URL', () => {
		const given = (backend: unknown) =>
			parseConfig(json({ server: 'http://x', repositories: [{ name: 'a' }], backend })).backend;
		expect(given('http://127.0.0.1:7800/')).toBe('http://127.0.0.1:7800');
		for (const wrong of ['127.0.0.1:7800', '', 7, null, 'http://user:pass@x']) {
			expect(() => given(wrong)).toThrow('`backend` must');
		}
	});

	it('takes a server with a path, and drops a trailing slash', () => {
		expect(
			parseConfig(json({ server: 'https://urd.example/api/', repositories: [{ name: 'a' }] }))
				.server
		).toBe('https://urd.example/api');
	});

	it('fetches images from other sites unless told not to', () => {
		const text = json({ server: 'http://x', repositories: [{ name: 'a' }], outsideImages: false });
		expect(parseConfig(text).outsideImages).toBe(false);
	});

	it('has no token unless one is given', () => {
		expect(
			parseConfig(json({ server: 'http://127.0.0.1:7700', repositories: [{ name: 'a' }] })).token
		).toBeNull();
	});

	it('says what is wrong', () => {
		const cases: [string, RegExp][] = [
			['{', /not JSON/],
			[json([]), /an object/],
			[json({ repositories: [{ name: 'a' }] }), /`server`/],
			[json({ server: 'ftp://x', repositories: [{ name: 'a' }] }), /`server`.*http/],
			[json({ server: 'http://x?y=1', repositories: [{ name: 'a' }] }), /`server`/],
			[json({ server: 'http://x', repositories: [] }), /`repositories`/],
			[json({ server: 'http://x', repositories: [{ name: 'A' }] }), /`repositories\[0\]\.name`/],
			[json({ server: 'http://x', repositories: [{ name: 'a/../b' }] }), /name/],
			[json({ server: 'http://x', repositories: [{ name: 'a' }, { name: 'a' }] }), /twice/],
			[json({ server: 'http://x', repositories: [{ name: 'a', extra: 1 }] }), /`extra`/],
			[json({ server: 'http://x', repositories: [{ name: 'a' }], tokn: 'x' }), /`tokn`/],
			[json({ server: 'http://x', repositories: [{ name: 'a' }], token: 3 }), /`token`/],
			[
				json({ server: 'http://x', repositories: [{ name: 'a' }], outsideImages: 'no' }),
				/`outsideImages`/
			]
		];
		for (const [text, error] of cases) {
			expect(() => parseConfig(text), text).toThrow(error);
		}
	});
});
