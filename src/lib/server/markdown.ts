/**
 * READMEs rendered safely.
 *
 * A README is written by anyone who can write to a repository, and read by everyone who
 * opens it: it is untrusted. So:
 *
 * - HTML in it is kept only for a list of tags that lay out text, and of their attributes that
 *   do no more. Any other tag shows as the text it was written as.
 * - What Markdown makes and what is written as HTML go through the same rules, once, at the
 *   sanitiser (`rewrite`): there is no second way in.
 * - Links go only to `http`, `https`, `mailto`, the page itself (`#…`) or the repository.
 * - A relative link goes to the forge's page of that path at the same revision, an image of
 *   the repository to its raw bytes. An image from elsewhere is fetched by the forge, or
 *   is a link: the page loads nothing from other sites (its Content-Security-Policy says so
 *   too).
 * - Ids get the prefix `md-`, so a README can't name an element of the page.
 * - Alignment is a class, not an inline style, which the page's policy forbids.
 * - A block of code is coloured by the forge's highlighter, which writes only spans with
 *   classes from a fixed list.
 * - A flowchart (a `mermaid` block) is drawn by the server. The drawing is put in after the
 *   sanitiser, in the place of a mark the README's author cannot know.
 * - Tags are closed where they were opened: a README cannot end an element of the page.
 */

import { randomUUID } from 'node:crypto';
import MarkdownIt, { type MarkdownIt as Renderer, type Token } from 'markdown-it';
import sanitizeHtml from 'sanitize-html';
import { languageNamed, languageOf } from '../language';
import { href } from '../paths';
import { drawFlowchart } from './flowchart';
import { escapeHtml, highlightText } from './highlight';

/** Where a README is: its repository, the revision it is read at, and its directory. */
export interface Place {
	repo: string;
	rev: string;
	/** The directory that holds the README; empty for the root. */
	dir: string;
	/**
	 * The forge's own address of an image on another site, null for one it does not fetch.
	 * Without it, every image from elsewhere is a link.
	 */
	outsideImage?: (url: string) => string | null;
	/** Whether the page holds many texts: their headings then have no id, which could be the same. */
	many?: boolean;
}

/** What the renderer is handed beside the text. */
type Env = {
	/** The blocks of code already coloured, as HTML. */
	coloured: Map<Token, string>;
	/** The marks that stand for the blocks drawn. */
	marks: Map<Token, string>;
	/** Whether headings have no id. */
	many: boolean;
};

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const OUTSIDE = /^(https?:|mailto:)/i;

/**
 * A relative link resolved against a directory: the path it names, whether it names a
 * directory, and its fragment. Null if it leaves the repository or does not decode.
 */
export function resolveLink(
	link: string,
	dir: string
): { path: string; dir: boolean; hash: string } | null {
	const hashAt = link.indexOf('#');
	const hash = hashAt < 0 ? '' : link.slice(hashAt);
	let rest = hashAt < 0 ? link : link.slice(0, hashAt);
	const queryAt = rest.indexOf('?');
	if (queryAt >= 0) rest = rest.slice(0, queryAt);
	let decoded: string;
	try {
		decoded = decodeURIComponent(rest);
	} catch {
		return null;
	}
	if (decoded.includes('\u0000')) return null;
	const absolute = decoded.startsWith('/');
	const stack = absolute || dir === '' ? [] : dir.split('/');
	const parts = decoded.split('/');
	let isDir = false;
	parts.forEach((part, i) => {
		const last = i === parts.length - 1;
		isDir = last && (part === '' || part === '.' || part === '..');
	});
	for (const part of parts) {
		if (part === '' || part === '.') continue;
		if (part === '..') {
			if (stack.length === 0) return null;
			stack.pop();
			continue;
		}
		stack.push(part);
	}
	return { path: stack.join('/'), dir: isDir || stack.length === 0, hash };
}

/** The id of a heading, from its text. */
function slug(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, '-')
		.replace(/^-+|-+$/g, '');
}

/** The text of an inline token's children, as written. */
function inlineText(token: Token | undefined): string {
	if (!token?.children) return '';
	return token.children
		.filter((child) => child.type === 'text' || child.type === 'code_inline')
		.map((child) => child.content)
		.join('');
}

function makeRenderer(): Renderer {
	const md = MarkdownIt({ html: true, linkify: true, typographer: false });

	md.core.ruler.push('forge', (state) => {
		const used = new Map<string, number>();
		const tokens = state.tokens;
		for (let i = 0; i < tokens.length; i++) {
			const token = tokens[i];
			if (token.type === 'heading_open' && !(state.env as Env).many) {
				const base = slug(inlineText(tokens[i + 1])) || 'section';
				const count = used.get(base) ?? 0;
				used.set(base, count + 1);
				token.attrSet('id', count === 0 ? base : `${base}-${count}`);
			}
		}
	});

	md.renderer.rules.fence = (tokens, idx, _options, env) => {
		const token = tokens[idx];
		const mark = (env as Env).marks.get(token);
		if (mark !== undefined) return `<pre>${mark}</pre>\n`;
		const html = (env as Env).coloured.get(token) ?? escapeHtml(token.content);
		const name = /^[\w-]+/.exec(token.info.trim())?.[0];
		return `<pre><code${name ? ` class="language-${name}"` : ''}>${html}</code></pre>\n`;
	};

	// The sanitiser would write a tag it does not keep in its own way: `Vec<T>` as `Vec<t>`.
	const written = (tokens: Token[], idx: number) =>
		tokens[idx].content.replace(/<(?=\/?([a-z][^\s/>]*))/gi, (sign, tag: string) => {
			const name = tag.toLowerCase();
			return KEPT.has(name) || Object.hasOwn(PLAIN, name) ? sign : '&lt;';
		});
	md.renderer.rules.html_block = written;
	md.renderer.rules.html_inline = written;

	return md;
}

/** Where a link of a README goes; null for one that goes nowhere the forge allows. */
function linkTarget(written: string, place: Place): string | null {
	const link = written.trim();
	if (link.startsWith('#')) return link.length > 1 ? `#md-${link.slice(1)}` : '#';
	if (link.startsWith('//')) return `https:${link}`;
	if (OUTSIDE.test(link)) return link;
	if (SCHEME.test(link)) return null;
	const target = resolveLink(link, place.dir);
	if (!target) return null;
	const view = target.dir ? 'tree' : 'blob';
	let hash = target.hash;
	if (!target.dir && languageOf(target.path) === 'markdown') {
		// The page of a Markdown file shows it rendered: a heading's id has the forge's prefix,
		// and a line is on the page of its code.
		if (/^#L\d+/.test(hash)) hash = `?view=code${hash}`;
		else if (hash.length > 1) hash = `#md-${hash.slice(1)}`;
	}
	return href({ repo: place.repo, view, rev: place.rev, path: target.path }) + hash;
}

/** Where an image of a README is: in the repository or in the text itself, elsewhere, or nowhere. */
function imageSource(written: string, place: Place): { src: string } | { outside: string } | null {
	const src = written.trim();
	if (/^(https?:|\/\/)/i.test(src)) {
		const outside = src.startsWith('//') ? `https:${src}` : src;
		const own = place.outsideImage?.(outside);
		return own ? { src: own } : { outside };
	}
	if (/^data:image\//i.test(src)) return { src };
	if (src === '' || SCHEME.test(src)) return null;
	const target = resolveLink(src, place.dir);
	if (!target || target.dir) return null;
	return { src: href({ repo: place.repo, view: 'raw', rev: place.rev, path: target.path }) };
}

/** Tags that lay out text, beside those Markdown makes. */
const LAYOUT = `abbr b caption cite dd details dfn div dl dt figcaption figure i ins kbd mark
	picture q samp small source sub summary sup tfoot tt u var`.split(/\s+/);

/** Tags kept for what they hold: they say or do something the page has no use for. */
const PLAIN: Record<string, string> = {
	address: 'div',
	article: 'div',
	aside: 'div',
	big: 'span',
	center: 'div',
	font: 'span',
	footer: 'div',
	header: 'div',
	main: 'div',
	nav: 'div',
	section: 'div',
	strike: 's',
	time: 'span',
	wbr: 'span'
};

type Attributes = Record<string, string>;

/** The side a tag asks to be aligned to, as the attribute or as a style. */
function alignment(tag: string, attributes: Attributes): string | null {
	const asked =
		tag === 'center'
			? 'center'
			: (/(?:^|;)\s*text-align\s*:\s*(\w+)/i.exec(attributes.style ?? '')?.[1] ?? attributes.align);
	const side = asked?.toLowerCase();
	return side === 'left' || side === 'right' || side === 'center' ? side : null;
}

/** A width or a height, in pixels or as a part of the room; null for anything else. */
const length = (value: string | undefined) =>
	/^\s*(\d{1,4})(?:\.\d+)?\s*(?:px)?\s*$/i.exec(value ?? '')?.[1] ??
	/^\s*(\d{1,3}%)\s*$/.exec(value ?? '')?.[1] ??
	null;

/**
 * What the forge makes of a tag of a README and its attributes. `inLink` is whether the tag is
 * in a link, where another one cannot be.
 */
function rewrite(tag: string, given: Attributes, place: Place, inLink: boolean): sanitizeHtml.Tag {
	const tagName = PLAIN[tag] ?? tag;
	const attribs: Attributes = { ...given };
	for (const name of ['id', 'name', 'align', 'style', 'width', 'height']) delete attribs[name];
	// A name to link to: `id`, or `name` as links had it.
	const id = given.id || (tag === 'a' ? given.name : '');
	if (id) attribs.id = `md-${id}`;
	const side = alignment(tag, given);
	if (side) {
		const kind = tag === 'img' ? 'float' : 'align';
		if (kind === 'align' || side !== 'center') attribs.class = `${kind}-${side}`;
	}
	if (tag === 'img' || tag === 'td' || tag === 'th') {
		for (const name of ['width', 'height'] as const) {
			const size = length(given[name]);
			if (size !== null) attribs[name] = size;
		}
	}
	if (tag === 'a') {
		const target = given.href === undefined ? null : linkTarget(given.href, place);
		delete attribs.href;
		delete attribs.rel;
		if (target !== null) attribs.href = target;
		if (target !== null && OUTSIDE.test(target)) attribs.rel = 'nofollow noopener noreferrer';
	}
	if (tag === 'img') {
		const source = imageSource(given.src ?? '', place);
		const alt = given.alt ?? '';
		if (source && 'src' in source)
			return { tagName, attribs: { ...attribs, alt, src: source.src } };
		// Every reader's browser would load an image from elsewhere that the forge does not
		// fetch: a link to it is loaded only by those who follow it.
		if (source && !inLink) {
			return {
				tagName: 'a',
				attribs: { href: source.outside, rel: 'nofollow noopener noreferrer' },
				text: alt || (source.outside.split('/').at(-1) ?? 'image')
			};
		}
		return { tagName: 'span', attribs: {}, text: alt || (source ? 'image' : '') };
	}
	if (tag === 'source') {
		// The image for a dark or a light page.
		const first = (given.srcset ?? '').trim().split(/[\s,]/)[0];
		const source = imageSource(first, place);
		if (!source || !('src' in source) || !SCHEMES.test(given.media ?? '')) {
			return { tagName, attribs: {} };
		}
		return { tagName, attribs: { srcset: source.src, media: given.media } };
	}
	return { tagName, attribs };
}

const SCHEMES = /^\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/;
const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
const KEPT = new Set([
	...HEADINGS,
	...LAYOUT,
	...`a blockquote br code del em hr img li ol p pre s span strong table tbody td th thead tr
	ul`.split(/\s+/)
]);

const SANITIZE: sanitizeHtml.IOptions = {
	allowedTags: [...KEPT],
	allowedAttributes: {
		'*': ['id', 'title'],
		a: ['href', 'rel'],
		img: ['src', 'alt', 'width', 'height'],
		source: ['srcset', 'media'],
		th: ['colspan', 'rowspan', 'width', 'height'],
		td: ['colspan', 'rowspan', 'width', 'height'],
		ol: ['start', 'reversed'],
		li: ['value'],
		details: ['open']
	},
	allowedClasses: {
		'*': ['align-left', 'align-right', 'align-center'],
		img: ['float-left', 'float-right'],
		code: [/^language-[\w-]+$/],
		span: [/^tk-[a-z-]+$/, /^fs-[ibu]$/]
	},
	allowedSchemes: ['http', 'https', 'mailto'],
	allowedSchemesByTag: { img: ['data'] },
	allowProtocolRelative: false,
	disallowedTagsMode: 'escape'
};

/** The HTML of a README, with only what the forge lets one hold. */
function sanitize(html: string, place: Place): string {
	let links = 0;
	return sanitizeHtml(html, {
		...SANITIZE,
		onOpenTag: (name) => {
			if (name === 'a') links++;
		},
		onCloseTag: (name) => {
			if (name === 'a') links--;
		},
		transformTags: Object.fromEntries(
			[...KEPT, ...Object.keys(PLAIN)].map((tag) => [
				tag,
				(name: string, attribs: Attributes) => rewrite(name, attribs, place, links > 0)
			])
		)
	});
}

const renderer = makeRenderer();

/** The most flowcharts drawn in one README; the ones past it show as text. */
export const MAX_DRAWINGS = 12;

/** A drawing, and the text it is made from. */
function figure(svg: string, source: string): string {
	return `<figure class="diagram"><div class="canvas" tabindex="0" role="group" aria-label="Diagram">${svg}</div><details><summary>Source of the diagram</summary><pre><code>${escapeHtml(source)}</code></pre></details></figure>`;
}

/** The most characters of code coloured in one README; the blocks past it stay plain. */
export const COLOURED_CHARS = 128 * 1024;

/** The safe HTML of a README. */
export async function renderMarkdown(source: string, place: Place): Promise<string> {
	const env: Env = { coloured: new Map(), marks: new Map(), many: place.many ?? false };
	const drawings = new Map<string, string>();
	const tokens = renderer.parse(source, env);
	let left = COLOURED_CHARS;
	for (const token of tokens) {
		if (token.type !== 'fence') continue;
		if (/^mermaid\b/i.test(token.info.trim()) && drawings.size < MAX_DRAWINGS) {
			const svg = await drawFlowchart(token.content);
			if (svg === null) continue;
			const mark = randomUUID();
			env.marks.set(token, mark);
			drawings.set(`<pre>${mark}</pre>`, figure(svg, token.content));
			continue;
		}
		const language = languageNamed(token.info);
		if (language === null || token.content.length > left) continue;
		left -= token.content.length;
		const lines = await highlightText(token.content, language);
		env.coloured.set(token, lines.join('\n') + '\n');
	}
	let html = sanitize(renderer.renderer.render(tokens, renderer.options, env), place);
	for (const [mark, drawing] of drawings) html = html.replace(mark, () => drawing);
	return html;
}
