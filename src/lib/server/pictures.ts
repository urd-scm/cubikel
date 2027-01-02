/** The pictures people and organizations chose. The backend keeps them, drawn again. */

import { fail, type RequestEvent } from '@sveltejs/kit';
import { PICTURE_PREFIX } from '../people';
import { asCaller, owners, refused, type Problem } from './accounts';
import { config } from './config';

/** How long the pages go on with the pictures they know. */
const KNOWN_FOR_MS = 10_000;
/** How long a page waits to know them: it is shown without otherwise. */
const TIMEOUT_MS = 1000;

/** The most bytes of a file, as the backend says too. */
const MAX_FILE = 8 * 1024 * 1024;

let known: { at: number; pictures: Promise<ReadonlyMap<string, string>> } | null = null;

async function ask(): Promise<ReadonlyMap<string, string>> {
	try {
		const answer = await owners().pictured({}, { timeoutMs: TIMEOUT_MS });
		return new Map(answer.owners.map((of) => [of.name, of.picture]));
	} catch (thrown) {
		console.error('the pictures of people are not known:', thrown);
		return new Map();
	}
}

/** The id of the picture beside each name that has one. */
export function pictures(): Promise<ReadonlyMap<string, string>> {
	if (config().backend === null) return Promise.resolve(new Map());
	const now = Date.now();
	if (!known || now - known.at > KNOWN_FOR_MS) known = { at: now, pictures: ask() };
	return known.pictures;
}

/** Why a file was not sent on, in the way of the backend's refusals. */
function wrong(form: string, message: string) {
	const problem: Problem = { form, field: null, message, typed: {} };
	return fail(400, { problem });
}

/** Changes or removes a picture of `name`, as a form asks. */
export async function changePicture(event: RequestEvent, name: string) {
	// In the address, as a form that is too large isn't read.
	const banner = event.url.searchParams.get('which') === 'banner';
	const where = banner ? 'banner' : 'picture';
	const form = await event.request.formData().catch(() => null);
	const file = form?.get('file');
	const removes = form?.get('do') === 'remove';
	let content: Uint8Array | undefined;
	if (form === null || (file instanceof File && file.size > MAX_FILE)) {
		return wrong(where, 'This file is too large: 8 MB at most.');
	}
	if (!removes) {
		// A form sent with no file holds an empty one, which would remove the picture.
		if (!(file instanceof File) || file.size === 0) return wrong(where, 'Choose a file first.');
		content = new Uint8Array(await file.arrayBuffer());
	}
	try {
		await owners().setPicture({ name, banner, content }, asCaller(event));
	} catch (thrown) {
		return refused(event, where, thrown);
	}
	known = null;
	return { done: where, message: removes ? 'Removed.' : 'Saved.' };
}

/** A picture, as an answer to a browser. Its address changes with it. */
export async function servePicture(pathname: string): Promise<Response> {
	const id = pathname.slice(PICTURE_PREFIX.length);
	const type = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' };
	const none = () => new Response('There is no such picture.\n', { status: 404, headers: type });
	if (!/^[0-9a-f]{32}$/.test(id) || config().backend === null) return none();
	try {
		const { mediaType, content } = await owners().picture({ id });
		// The backend draws these two only.
		if (mediaType !== 'image/png' && mediaType !== 'image/jpeg') return none();
		return new Response(content as Uint8Array<ArrayBuffer>, {
			headers: { 'content-type': mediaType, 'cache-control': 'public, max-age=31536000, immutable' }
		});
	} catch {
		return none();
	}
}
