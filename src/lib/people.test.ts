import { describe, expect, it } from 'vitest';
import { browserName, pathBack } from './people';

describe('pathBack', () => {
	it('keeps a path of this site', () => {
		for (const path of ['/', '/urd/tree/main?after=x', '/~account'])
			expect(pathBack(path)).toBe(path);
	});
	it('leads nowhere else', () => {
		for (const path of [
			null,
			'',
			'urd',
			'//evil.example',
			'/\\evil.example',
			'/\t/evil.example',
			'\n//evil.example',
			'https://evil.example',
			'javascript:alert(1)'
		]) {
			expect(pathBack(path)).toBe('/');
		}
	});
});

describe('browserName', () => {
	it('names browsers and systems', () => {
		const linux = 'Mozilla/5.0 (X11; Linux x86_64';
		expect(browserName(`${linux}; rv:146.0) Gecko/20100101 Firefox/146.0`)).toBe(
			'Firefox on Linux'
		);
		expect(
			browserName(`${linux}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36`)
		).toBe('Chrome on Linux');
		expect(
			browserName(
				'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1'
			)
		).toBe('Safari on iPhone');
		expect(browserName('curl/8.0')).toBe('Unknown browser');
	});
});
