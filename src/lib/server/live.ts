/**
 * What tells the pages being read that their repository changed. Each asks for its own address
 * as a stream of events, and reads the page again when it is told: a stream says that something
 * is new, never what, so that a reader sees what they may see and nothing else.
 *
 * However many pages are read, a repository is watched once: its refs by a stream of the Urd
 * server, its workspaces by asking for them, as the server has no stream of all of them, and
 * what the forge keeps by a call that waits in its backend.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import type { CallOptions } from '@connectrpc/connect';
import type { RequestEvent } from '@sveltejs/kit';
import { asCaller, live } from './accounts';
import { config } from './config';
import { openedNamed } from './opened';
import { clients, type Clients } from './urd';
import { readWorkspaces } from './workspace-list';

/** How often the workspaces are asked for. */
const WORKSPACES_MS = 2_500;
/** How long before something that failed is tried again. */
const AGAIN_MS = 5_000;
/** How long a repository is watched once no page of it is read: the next is often near. */
const LINGER_MS = 60_000;
/** How long a stream lasts. The page asks again, and whether it may be read is asked again. */
const LASTS_MS = 10 * 60_000;
/** How often a stream with nothing to say shows it is there. */
const BEAT_MS = 20_000;

/** The most streams at once. A page without one is as it was made, and asks again later. */
const STREAMS = 5_000;

/** One repository, watched for all who read it. */
class Watched {
	/** When something last changed, as far as is known. */
	last = Date.now();
	private readonly readers = new Set<() => void>();
	private readonly stop = new AbortController();
	private leaving: NodeJS.Timeout | undefined;

	constructor(
		repo: string,
		private readonly c: Clients,
		asked: CallOptions,
		private readonly ended: () => void
	) {
		this.keep(() => this.refs());
		this.keep(() => this.workspaces());
		if (config().backend !== null) this.keep(() => this.kept(repo, asked));
	}

	join(reader: () => void): () => void {
		clearTimeout(this.leaving);
		this.readers.add(reader);
		return () => {
			this.readers.delete(reader);
			if (this.readers.size > 0) return;
			this.leaving = setTimeout(() => {
				this.stop.abort();
				this.ended();
			}, LINGER_MS);
			this.leaving.unref();
		};
	}

	private changed() {
		this.last = Date.now();
		for (const reader of this.readers) reader();
	}

	/** Follows one thing until the end, again each time it is cut. */
	private keep(follow: () => Promise<void>) {
		const { signal } = this.stop;
		void (async () => {
			while (!signal.aborted) {
				// What fails here only makes the page less lively: its own calls say why.
				await follow().catch(() => {});
				await sleep(AGAIN_MS, undefined, { signal, ref: false }).catch(() => {});
			}
		})();
	}

	private async refs() {
		const parts = this.c.watch.watchRefs({}, { signal: this.stop.signal, timeoutMs: 0 });
		let current = false;
		for await (const part of parts) {
			// Where they are at first counts too: they may have moved while no one watched.
			if (part.current || (current && part.refs.length > 0)) this.changed();
			current ||= part.current;
		}
	}

	private async workspaces() {
		const { signal } = this.stop;
		let known: string | null = null;
		for (;;) {
			const { found } = await readWorkspaces(this.c);
			const now = found
				.map(({ name, workspace }) => `${name} ${workspace?.version ?? 0n}`)
				.join('\n');
			if (known !== null && now !== known) this.changed();
			known = now;
			await sleep(WORKSPACES_MS, undefined, { signal, ref: false });
		}
	}

	private async kept(repository: string, asked: CallOptions) {
		const { signal } = this.stop;
		let seen = 0n;
		for (;;) {
			const { now } = await live().changed(
				{ repository, seen },
				{ ...asked, signal, timeoutMs: 30_000 }
			);
			if (seen !== 0n && now !== seen) this.changed();
			seen = now;
		}
	}
}

const watched = new Map<string, Watched>();

/** The repository as it is watched for whoever reads it with the same token. */
function watchedFor(event: RequestEvent, repo: string): Watched {
	const key = `${repo}\n${openedNamed(repo)?.token ?? ''}`;
	let found = watched.get(key);
	if (!found) {
		found = new Watched(repo, clients(repo), asCaller(event), () => watched.delete(key));
		watched.set(key, found);
	}
	return found;
}

/** Streams under way, to end when the server stops: it waits for them otherwise. */
const streams = new Set<() => void>();
process.once('SIGTERM', endStreams);
process.once('SIGINT', endStreams);
function endStreams() {
	for (const end of streams) end();
}

/** Whether a request is for the stream of a page, and not for the page. */
export function asksForStream(request: Request): boolean {
	return request.method === 'GET' && request.headers.get('accept') === 'text/event-stream';
}

/** The stream of a page of `repo`, made at the time its address says. */
export function streamOf(event: RequestEvent, repo: string): Response {
	if (streams.size >= STREAMS) return new Response(null, { status: 503 });
	const since = Number(event.url.searchParams.get('since')) || 0;
	const of = watchedFor(event, repo);
	const text = new TextEncoder();
	let end = () => {};
	const body = new ReadableStream<Uint8Array>({
		start(stream) {
			const tell = () => stream.enqueue(text.encode(`data: ${of.last}\n\n`));
			const beat = setInterval(() => stream.enqueue(text.encode(':\n\n')), BEAT_MS);
			const leave = of.join(tell);
			const lasts = setTimeout(() => end(), LASTS_MS);
			end = () => {
				end = () => {};
				streams.delete(close);
				clearInterval(beat);
				clearTimeout(lasts);
				leave();
				try {
					stream.close();
				} catch {
					// Its reader left first.
				}
			};
			const close = () => end();
			streams.add(close);
			stream.enqueue(text.encode(':\n\n'));
			if (of.last >= since) tell();
		},
		cancel: () => end()
	});
	return new Response(body, {
		headers: {
			'content-type': 'text/event-stream',
			'cache-control': 'no-store',
			// Some proxies hold an answer back until it is whole.
			'x-accel-buffering': 'no'
		}
	});
}
