import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchImage, IMAGE_BYTES, imageAt, imageOf, imagePath, isPublic } from './images';

const servers: Server[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) {
		server.closeAllConnections();
		server.close();
	}
});

/** A site on this machine, which only the rules of these tests may reach. */
async function site(answer: RequestListener): Promise<string> {
	const server = createServer(answer);
	servers.push(server);
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const here = { allowed: (address: string) => address === '127.0.0.1', anyPort: true };
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

describe('the address of an image', () => {
	it('names an image only as the forge wrote it', () => {
		const url = 'https://x.example/a b.png?c=é&d';
		const path = imagePath(url)!;
		expect(path).toMatch(/^\/~image\/[\w-]{22}\/[\w-]+$/);
		expect(imageOf(path)).toBe(url);
		const other = Buffer.from('http://127.0.0.1/').toString('base64url');
		expect(imageOf(path.replace(/[^/]+$/, other))).toBeNull();
		expect(
			imageOf(path.replace(/image\/./, (s) => s.slice(0, -1) + (s.endsWith('A') ? 'B' : 'A')))
		).toBeNull();
		for (const bad of ['/~image/', '/~image/x/y', '/urd', `${path}/`])
			expect(imageOf(bad)).toBeNull();
	});

	it('is only of a plain http or https URL', () => {
		for (const url of [
			'ftp://x.example/a.png',
			'file:///etc/passwd',
			'https://x.example:8443/a.png',
			'http://x.example:22/',
			'https://user:secret@x.example/a.png',
			'https://',
			`https://x.example/${'a'.repeat(2048)}`
		]) {
			expect(imagePath(url), url).toBeNull();
		}
		expect(imagePath('https://x.example:443/a.png')).not.toBeNull();
	});
});

describe('the addresses fetched', () => {
	it('are public ones', () => {
		for (const address of ['1.1.1.1', '140.82.121.4', '2606:4700:4700::1111']) {
			expect(isPublic(address), address).toBe(true);
		}
		for (const address of [
			'0.0.0.0',
			'10.1.2.3',
			'100.64.0.1',
			'100.127.255.255',
			'127.0.0.1',
			'169.254.169.254',
			'172.16.0.1',
			'172.31.255.255',
			'192.168.1.1',
			'198.18.0.1',
			'224.0.0.1',
			'255.255.255.255',
			'::',
			'::1',
			'::ffff:127.0.0.1',
			'::ffff:7f00:1',
			'64:ff9b::7f00:1',
			'2001::1',
			'2001:db8::1',
			'2002:7f00:1::',
			'fc00::1',
			'fd7a:115c:a1e0::1',
			'fe80::1',
			'ff02::1',
			'localhost',
			''
		]) {
			expect(isPublic(address), address).toBe(false);
		}
	});

	it('are never of this machine', () => {
		for (const own of Object.values(networkInterfaces()).flat()) {
			expect(isPublic(own!.address), own!.address).toBe(false);
		}
	});

	it('are checked however they are written', async () => {
		const asked = vi.fn();
		const { port } = new URL(await site(asked));
		for (const host of [
			'127.0.0.1',
			'127.1',
			'2130706433',
			'0x7f.1',
			'localhost',
			'[::1]',
			'[::ffff:127.0.0.1]'
		]) {
			await expect(fetchImage(`http://${host}:${port}/`, { anyPort: true }), host).rejects.toThrow(
				/not public/
			);
		}
		expect(asked).not.toHaveBeenCalled();
	});
});

describe('an image fetched', () => {
	it('comes with its type, and tells the site nothing of the reader', async () => {
		let headers = {};
		const at = await site((request, response) => {
			headers = request.headers;
			response.writeHead(200, { 'content-type': 'image/PNG; x=y', 'set-cookie': 'a=b' }).end(png);
		});
		const image = await fetchImage(`${at}/a.png`, here);
		expect(image.type).toBe('image/png');
		expect(Buffer.from(image.content)).toEqual(png);
		expect(Object.keys(headers).sort()).toEqual([
			'accept',
			'accept-encoding',
			'connection',
			'host',
			'user-agent'
		]);
	});

	it('is refused if it is something else, too large, or an error', async () => {
		const at = await site((request, response) => {
			const type = { 'content-type': 'image/png' };
			if (request.url === '/html')
				response.writeHead(200, { 'content-type': 'text/html' }).end('x');
			else if (request.url === '/none') response.writeHead(200).end('x');
			else if (request.url === '/gzip')
				response.writeHead(200, { ...type, 'content-encoding': 'gzip' }).end('x');
			else if (request.url === '/said')
				response.writeHead(200, { ...type, 'content-length': IMAGE_BYTES + 1 }).write('x');
			else if (request.url === '/large') {
				response.writeHead(200, type);
				response.end(Buffer.alloc(IMAGE_BYTES + 1));
			} else response.writeHead(404, type).end(png);
		});
		for (const [path, why] of [
			['html', /not an image/],
			['none', /not an image/],
			['gzip', /compressed/],
			['said', /too large/],
			['large', /too large/],
			['gone', /404/]
		] as const) {
			await expect(fetchImage(`${at}/${path}`, here), path).rejects.toThrow(why);
		}
	});

	it('is given up after a while, even if it keeps coming', async () => {
		const at = await site((_, response) => {
			response.writeHead(200, { 'content-type': 'image/png' });
			const drip = setInterval(() => response.write('x'), 20);
			response.on('close', () => clearInterval(drip));
		});
		await expect(fetchImage(at, { ...here, timeout: 150 })).rejects.toThrow();
	});

	it('is followed where it moved, but not to an address that is not allowed', async () => {
		const at = await site((request, response) => {
			const to = {
				'/moved': '/a.png',
				'/inside': 'http://10.0.0.1/a.png',
				'/file': 'file:///etc/passwd',
				'/loop': '/loop'
			}[request.url ?? ''];
			if (to) response.writeHead(302, { location: to }).end();
			else response.writeHead(200, { 'content-type': 'image/png' }).end(png);
		});
		expect((await fetchImage(`${at}/moved`, here)).type).toBe('image/png');
		await expect(fetchImage(`${at}/inside`, here)).rejects.toThrow(/not public/);
		await expect(fetchImage(`${at}/file`, here)).rejects.toThrow();
		await expect(fetchImage(`${at}/loop`, here)).rejects.toThrow(/too many times/);
	});
});

describe('the images kept', () => {
	it('are fetched once, and a failure is tried again later', async () => {
		const now = vi.spyOn(Date, 'now');
		try {
			now.mockReturnValue(1_000_000);
			const good = vi.fn(() => Promise.resolve({ type: 'image/png', content: png }));
			await Promise.all([
				imageAt('https://x.example/1', good),
				imageAt('https://x.example/1', good)
			]);
			expect(good).toHaveBeenCalledTimes(1);
			const bad = vi.fn(() => Promise.reject(new Error('no')));
			expect(await imageAt('https://x.example/2', bad)).toBeNull();
			expect(await imageAt('https://x.example/2', bad)).toBeNull();
			expect(bad).toHaveBeenCalledTimes(1);
			now.mockReturnValue(1_000_000 + 61_000);
			await imageAt('https://x.example/2', bad);
			await imageAt('https://x.example/1', good);
			expect([bad.mock.calls.length, good.mock.calls.length]).toEqual([2, 1]);
		} finally {
			now.mockRestore();
		}
	});

	it('are fetched a few at once', async () => {
		let now = 0;
		let most = 0;
		const slow = async () => {
			most = Math.max(most, ++now);
			await new Promise((done) => setTimeout(done, 5));
			now--;
			return { type: 'image/png', content: png };
		};
		const all = await Promise.all(
			Array.from({ length: 40 }, (_, i) => imageAt(`https://y.example/${i}`, slow))
		);
		expect(all.every(Boolean)).toBe(true);
		expect(most).toBe(12);
	});
});
