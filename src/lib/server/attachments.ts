/** What is kept beside the history: the plans and notes of a workspace, or of a change. */

import type { Attachment } from '../gen/urd/attach/v1/attach_pb.js';
import { decodeText, isBinary } from '../content';
import type { AttachmentView } from '../types';
import { escapeHtml } from './highlight';
import { messageOf, README_BYTES } from './pages';
import type { Clients } from './urd';

/** The most whose text a page holds: the rest is listed. */
const SHOWN = 10;

/** What they are attached to: a workspace by its name, or a change by its id. */
export type AttachedTo =
	{ case: 'workspace'; value: string } | { case: 'change'; value: Uint8Array };

/**
 * The attachments of a workspace or a change, the plans first. None if they can't be read, as
 * from a server older than them: the page has more to show.
 */
export async function attachmentsOf(
	c: Clients,
	repo: string,
	rev: string,
	subject: AttachedTo
): Promise<AttachmentView[]> {
	try {
		const { attachments } = await c.attachments.list({ subject: { subject } });
		attachments.sort((a, b) => Number(b.kind === 'plan') - Number(a.kind === 'plan'));
		return await Promise.all(attachments.map((of, n) => view(c, repo, rev, of, n < SHOWN)));
	} catch (thrown) {
		console.error('the attachments are not known:', thrown);
		return [];
	}
}

async function view(
	c: Clients,
	repo: string,
	rev: string,
	of: Attachment,
	shown: boolean
): Promise<AttachmentView> {
	const found = {
		kind: of.kind,
		name: of.name,
		by: of.by,
		at: Number(of.millis) / 1000,
		size: Number(of.size),
		markdown: /\.(md|markdown)$/i.test(of.name),
		html: null
	};
	if (!shown || of.size > BigInt(README_BYTES)) return found;
	const { content } = await c.repo.readContent({ id: of.content });
	if (content === undefined || isBinary(content)) return found;
	const { text } = decodeText(content);
	return {
		...found,
		html: found.markdown ? await messageOf(repo, rev, text) : escapeHtml(text)
	};
}
