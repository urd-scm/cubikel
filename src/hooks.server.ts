/**
 * What every response of the forge goes through: the reader's colour scheme, the raw
 * bytes of files, and the headers that keep untrusted content inert.
 */

import { createHash } from 'node:crypto';
import { isHttpError, type RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { dev } from '$app/env';
import { isBinary } from '#lib/content.ts';
import script from '#lib/page.js?raw';
import { imageType } from '#lib/language.ts';
import type { Location } from '#lib/paths.ts';
import { PICTURE_PREFIX } from '#lib/people.ts';
import { signedIn } from '#lib/server/accounts.ts';
import { config } from '#lib/server/config.ts';
import { compressed } from '#lib/server/compress.ts';
import { imageAt, imageOf, isImagePath, KEPT_S } from '#lib/server/images.ts';
import { asksForStream, streamOf } from '#lib/server/live.ts';
import { opening, openedNamed } from '#lib/server/opened.ts';
import { raw } from '#lib/server/pages.ts';
import { servePicture } from '#lib/server/pictures.ts';
import { locate } from '#lib/server/repositories.ts';

/**
 * The policy of every page. Pages are rendered on the server and work without a script. The
 * only one that runs is the forge's own page.js, allowed by the hash of its text: a script a
 * repository would manage to put in a page has another hash. Styles, fonts and images come from the forge only (it fetches
 * an image of a README from elsewhere itself), and no page may be framed.
 */
export const PAGE_POLICY = [
	"default-src 'none'",
	`script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`,
	"style-src 'self'",
	"img-src 'self' data:",
	"font-src 'self'",
	// The page reads itself again when it changed.
	"connect-src 'self'",
	"form-action 'self'",
	"base-uri 'none'",
	"frame-ancestors 'none'"
].join('; ');

/**
 * The policy of a file's raw bytes: whatever they are, nothing in them runs, even an SVG or
 * an HTML file opened on its own.
 */
export const RAW_POLICY =
	"default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox";

const COMMON_HEADERS: Record<string, string> = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'same-origin',
	'cross-origin-opener-policy': 'same-origin',
	'cross-origin-resource-policy': 'same-origin',
	'permissions-policy': 'camera=(), microphone=(), geolocation=()'
};

function setHeaders(response: Response, policy: string): Response {
	// Responses of fetch and of redirects may have immutable headers: copy them if so.
	let result = response;
	try {
		result.headers.set('x-content-type-options', 'nosniff');
	} catch {
		result = new Response(response.body, response);
	}
	for (const [name, value] of Object.entries(COMMON_HEADERS)) result.headers.set(name, value);
	if (!dev || policy === RAW_POLICY) result.headers.set('content-security-policy', policy);
	return result;
}

/** The raw bytes of a file, served so that nothing in them runs. */
async function serveRaw(location: Parameters<typeof raw>[0], request: Request): Promise<Response> {
	let file: Awaited<ReturnType<typeof raw>>;
	try {
		file = await raw(location);
	} catch (thrown) {
		if (isHttpError(thrown)) {
			return new Response(thrown.body.message + '\n', {
				status: thrown.status,
				headers: { 'content-type': 'text/plain; charset=utf-8' }
			});
		}
		throw thrown;
	}
	const etag = `"${file.id}"`;
	const headers: Record<string, string> = {
		etag,
		// What is read for some may be read for them no more: it is asked again each time.
		'cache-control': openedNamed(location.repo)
			? 'private, no-cache'
			: file.immutable
				? 'public, max-age=31536000, immutable'
				: 'no-cache'
	};
	const image = file.kind === 'link' ? null : imageType(location.path);
	if (image) {
		headers['content-type'] = image;
	} else if (isBinary(file.content)) {
		const name = location.path.slice(location.path.lastIndexOf('/') + 1);
		headers['content-type'] = 'application/octet-stream';
		headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
	} else {
		headers['content-type'] = 'text/plain; charset=utf-8';
	}
	// A compressed answer carries the tag weakened (W/"…"): it names the same bytes.
	const asked = (request.headers.get('if-none-match') ?? '').split(',').map((t) => t.trim());
	if (asked.includes(etag) || asked.includes(`W/${etag}`) || asked.includes('*')) {
		return new Response(null, { status: 304, headers });
	}
	return new Response(file.content as Uint8Array<ArrayBuffer>, { headers });
}

/** An image of a README that is on another site, passed on by the forge. */
async function serveImage(path: string): Promise<Response> {
	const url = config().outsideImages ? imageOf(path) : null;
	const image = url === null ? null : await imageAt(url);
	if (image) {
		return new Response(image.content as Uint8Array<ArrayBuffer>, {
			headers: { 'content-type': image.type, 'cache-control': `public, max-age=${KEPT_S}` }
		});
	}
	return new Response(url === null ? 'There is no such image.\n' : 'The image cannot be read.\n', {
		status: url === null ? 404 : 502,
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }
	});
}

/** The page of a repository a URL names. Why it can't be known is said by the page itself. */
async function located(event: RequestEvent): Promise<Location | null> {
	try {
		return await locate(event);
	} catch (thrown) {
		if (!isHttpError(thrown)) throw thrown;
		event.locals.unlocated = thrown;
		return null;
	}
}

export const handle: Handle = (given) => opening(async () => answer(given));

const answer: Handle = async ({ event, resolve }) => {
	event.locals.at = Date.now();
	const theme = event.cookies.get('theme');
	event.locals.theme = theme === 'light' || theme === 'dark' ? theme : null;

	const accepted = event.request.headers.get('accept-encoding');
	if (event.request.method === 'GET' || event.request.method === 'HEAD') {
		if (isImagePath(event.url.pathname)) {
			const response = setHeaders(await serveImage(event.url.pathname), RAW_POLICY);
			return compressed(response, event.request.method, accepted);
		}
		if (event.url.pathname.startsWith(PICTURE_PREFIX)) {
			return setHeaders(await servePicture(event.url.pathname), RAW_POLICY);
		}
	}

	// The page of an account, `/~…`, is of no repository.
	event.locals.location = event.url.pathname.startsWith('/~') ? null : await located(event);
	if (event.locals.location?.view === 'raw') {
		const response = setHeaders(await serveRaw(event.locals.location, event.request), RAW_POLICY);
		return compressed(response, event.request.method, accepted);
	}

	if (asksForStream(event.request)) {
		const of = event.locals.location;
		// Nothing, and not to be asked again.
		if (!of) return new Response(null, { status: 204 });
		return setHeaders(streamOf(event, of.repo), PAGE_POLICY);
	}

	event.locals.account = await signedIn(event);
	const response = await resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%forge.theme%', event.locals.theme ?? 'system')
	});
	// A page made for one person is theirs: no cache between keeps it for another.
	if (event.locals.account && !response.headers.has('cache-control')) {
		response.headers.set('cache-control', 'private, no-cache');
	}
	return compressed(setHeaders(response, PAGE_POLICY), event.request.method, accepted);
};
