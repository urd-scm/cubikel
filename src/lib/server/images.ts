/**
 * Images of READMEs that are on other sites, fetched by the forge for its readers.
 *
 * A reader's browser loads nothing from elsewhere: the other site would learn who reads what.
 * The forge asks for the image itself, says nothing of the reader, and passes the bytes on.
 * A server that fetches what a README names must not be turned against its own network:
 *
 * - Only addresses the forge wrote in a page are fetched: each carries a signature.
 * - Only `http` and `https`, on their own ports, without credentials.
 * - Only public addresses. What a name resolves to is checked as the connection is made, so
 *   that a name cannot answer one address to the check and another to the connection. Each
 *   redirect is checked the same way.
 * - Only images, up to a size, within a time, and a few at once.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { lookup as resolveName } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { networkInterfaces } from 'node:os';

/** Where the images are: `~` is in no repository's name. */
const PREFIX = '/~image/';
/** The largest image passed on. */
export const IMAGE_BYTES = 5 * 1024 * 1024;
/** The longest address of an image. */
const URL_CHARS = 2048;
const TIMEOUT_MS = 10_000;
const REDIRECTS = 4;
/** The most images fetched at once, and the most that wait. */
const AT_ONCE = 12;
const WAITING = 200;
/** How long an image is kept, and how long a failure is. */
export const KEPT_S = 3600;
const FAILURE_KEPT_MS = 60_000;
/** The most bytes of images kept in memory. */
const KEPT_BYTES = 64 * 1024 * 1024;

const TYPES = new Set([
	'image/png',
	'image/jpeg',
	'image/gif',
	'image/webp',
	'image/avif',
	'image/svg+xml',
	'image/x-icon',
	'image/vnd.microsoft.icon',
	'image/bmp'
]);

/** An image, as it is passed on. */
export interface Image {
	type: string;
	content: Uint8Array;
}

/** Why an image is not passed on. */
export class ImageError extends Error {}

// The key lives as long as the process: a page of before a restart is loaded again.
const key = randomBytes(32);

const sign = (url: string) => createHmac('sha256', key).update(url).digest().subarray(0, 16);

/** The forge's address of an image elsewhere; null for one it would not fetch. */
export function imagePath(url: string): string | null {
	if (url.length > URL_CHARS || !fetchable(url)) return null;
	return `${PREFIX}${sign(url).toString('base64url')}/${Buffer.from(url).toString('base64url')}`;
}

/** Whether a path of the forge is one of an image elsewhere. */
export const isImagePath = (path: string) => path.startsWith(PREFIX);

/** The address of the image a path names; null unless the forge wrote the path. */
export function imageOf(path: string): string | null {
	const match = /^([\w-]{22})\/([\w-]+)$/.exec(path.slice(PREFIX.length));
	if (!isImagePath(path) || !match) return null;
	const url = Buffer.from(match[2], 'base64url').toString();
	const given = Buffer.from(match[1], 'base64url');
	const right = sign(url);
	return given.length === right.length && timingSafeEqual(given, right) ? url : null;
}

/** The URL, if its form is one the forge fetches. */
function fetchable(text: string): URL | null {
	let url: URL;
	try {
		url = new URL(text);
	} catch {
		return null;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
	// The port of the scheme is written as none.
	if (url.port !== '' || url.username !== '' || url.password !== '') return null;
	return url;
}

const reserved = new BlockList();
for (const [address, bits] of [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.88.99.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 3]
] as const) {
	reserved.addSubnet(address, bits, 'ipv4');
}
// Of IPv6, only 2000::/3 is public, without the ranges that hold an IPv4 address or examples.
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
for (const [address, bits] of [
	['2001::', 23],
	['2001:db8::', 32],
	['2002::', 16],
	['3fff::', 20]
] as const) {
	reserved.addSubnet(address, bits, 'ipv6');
}

/** Whether an address is on the internet, and not on a network this machine is on. */
export function isPublic(address: string): boolean {
	const family = isIP(address);
	if (family === 0) return false;
	const type = family === 6 ? 'ipv6' : 'ipv4';
	if (reserved.check(address, type)) return false;
	if (family === 6 && !publicV6.check(address, 'ipv6')) return false;
	// A machine at home may have public addresses, and so do its neighbours.
	const near = new BlockList();
	for (const own of Object.values(networkInterfaces()).flat()) {
		if (!own?.cidr) continue;
		const bits = Number(own.cidr.split('/')[1]);
		near.addSubnet(own.address, bits, own.family === 'IPv6' ? 'ipv6' : 'ipv4');
	}
	return !near.check(address, type);
}

/** What a test changes to fetch from a server of its own. */
export interface Rules {
	allowed: (address: string) => boolean;
	anyPort: boolean;
	timeout: number;
}

const RULES: Rules = { allowed: isPublic, anyPort: false, timeout: TIMEOUT_MS };

/** Resolves a name for a connection, and fails if any of its addresses is not allowed. */
function guarded(allowed: Rules['allowed']): LookupFunction {
	return (name, options, done) => {
		resolveName(name, { ...options, all: true }, (error, addresses) => {
			if (error) return done(error, '', 0);
			if (addresses.length === 0 || !addresses.every(({ address }) => allowed(address))) {
				return done(new ImageError('the address is not public'), '', 0);
			}
			if (options.all) return done(null, addresses);
			done(null, addresses[0].address, addresses[0].family);
		});
	};
}

/** One request: an image, or where it is instead. */
function request(url: URL, rules: Rules, signal: AbortSignal): Promise<Image | { moved: string }> {
	// An address written as numbers is connected to without being resolved.
	const host = url.hostname.replace(/^\[|\]$/g, '');
	if (isIP(host) !== 0 && !rules.allowed(host)) {
		return Promise.reject(new ImageError('the address is not public'));
	}
	return new Promise((done, fail) => {
		const asked = (url.protocol === 'https:' ? https : http).get(
			url,
			{
				agent: false,
				lookup: guarded(rules.allowed),
				signal,
				headers: {
					accept: 'image/*',
					'accept-encoding': 'identity',
					'user-agent': 'Urd-Forge'
				}
			},
			(response) => {
				const refuse = (why: string) => {
					// Closing it says it was cut: the reason comes first.
					fail(new ImageError(why));
					response.destroy();
				};
				const { statusCode = 0, headers } = response;
				if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
					response.destroy();
					return done({ moved: headers.location });
				}
				if (statusCode !== 200) return refuse(`the site answers ${statusCode}`);
				const type = (headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
				if (!TYPES.has(type)) return refuse('it is not an image');
				if ((headers['content-encoding'] ?? 'identity') !== 'identity') {
					return refuse('it is compressed');
				}
				if (Number(headers['content-length'] ?? 0) > IMAGE_BYTES) return refuse('it is too large');
				const parts: Buffer[] = [];
				let size = 0;
				response.on('data', (part: Buffer) => {
					size += part.length;
					if (size > IMAGE_BYTES) refuse('it is too large');
					else parts.push(part);
				});
				response.on('end', () => done({ type, content: Buffer.concat(parts) }));
				response.on('error', fail);
				response.on('aborted', () => fail(new ImageError('it was cut')));
			}
		);
		asked.on('error', fail);
	});
}

/** Fetches an image, through its redirects. */
export async function fetchImage(address: string, given: Partial<Rules> = {}): Promise<Image> {
	const rules = { ...RULES, ...given };
	const signal = AbortSignal.timeout(rules.timeout);
	let at = address;
	for (let i = 0; i <= REDIRECTS; i++) {
		const url = rules.anyPort ? new URL(at) : fetchable(at);
		if (!url) throw new ImageError('the forge does not fetch such an address');
		const answer = await request(url, rules, signal);
		if (!('moved' in answer)) return answer;
		try {
			at = new URL(answer.moved, url).href;
		} catch {
			throw new ImageError('it moved nowhere');
		}
	}
	throw new ImageError('it moved too many times');
}

interface Kept {
	until: number;
	bytes: number;
	image: Promise<Image | null>;
}
const kept = new Map<string, Kept>();
let keptBytes = 0;

function forget(url: string, entry: Kept) {
	if (kept.get(url) !== entry) return;
	kept.delete(url);
	keptBytes -= entry.bytes;
}

let running = 0;
const waiting: (() => void)[] = [];

/** Runs a fetch when fewer than `AT_ONCE` do. */
async function inTurn<T>(fetch: () => Promise<T>): Promise<T> {
	if (running >= AT_ONCE) {
		if (waiting.length >= WAITING) throw new ImageError('too many images are asked');
		// The one that ends leaves its place.
		await new Promise<void>((go) => waiting.push(go));
	} else {
		running++;
	}
	try {
		return await fetch();
	} finally {
		const next = waiting.shift();
		if (next) next();
		else running--;
	}
}

/** An image elsewhere, kept for a while; null if it cannot be passed on. */
export function imageAt(
	url: string,
	fetch: (url: string) => Promise<Image> = fetchImage
): Promise<Image | null> {
	const known = kept.get(url);
	if (known && Date.now() < known.until) {
		// The ones asked last are kept the longest.
		kept.delete(url);
		kept.set(url, known);
		return known.image;
	}
	if (known) forget(url, known);
	const entry: Kept = {
		until: Infinity,
		bytes: 0,
		image: inTurn(() => fetch(url)).then(
			(image) => {
				entry.until = Date.now() + KEPT_S * 1000;
				entry.bytes = image.content.length;
				keptBytes += entry.bytes;
				for (const [oldest, other] of kept) {
					if (keptBytes <= KEPT_BYTES) break;
					if (other !== entry) forget(oldest, other);
				}
				return image;
			},
			() => {
				entry.until = Date.now() + FAILURE_KEPT_MS;
				// Failures hold no bytes, and are bounded by their number.
				entry.bytes = 1024;
				keptBytes += entry.bytes;
				return null;
			}
		)
	};
	kept.set(url, entry);
	return entry.image;
}
