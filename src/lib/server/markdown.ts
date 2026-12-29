/**
 * READMEs rendered safely.
 *
 * A README is written by anyone who can write to a repository, and read by everyone who
 * opens it: it is untrusted. So:
 *
 * - Raw HTML is never HTML: markdown-it runs with `html: false`, which writes it as text.
 * - Links go only to `http`, `https`, `mailto`, the page itself (`#…`) or the repository;
 *   markdown-it already drops `javascript:`, `vbscript:`, `file:` and `data:` (but for
 *   images), and the forge drops every other scheme.
 * - A relative link goes to the forge's page of that path at the same revision, an image of
 *   the repository to its raw bytes. An image from elsewhere becomes a link: the page loads
 *   nothing from other sites (its Content-Security-Policy says so too).
 * - Headings get ids prefixed with `md-`, so a README can't name an element of the page.
 * - Table alignment is a class, not an inline style, which the page's policy forbids.
 * - A block of code is coloured by the forge's highlighter, which writes only spans with
 *   classes from a fixed list.
 * - A flowchart (a `mermaid` block) is drawn by the server. The drawing is put in after the
 *   sanitiser, in the place of a mark the README's author cannot know.
 * - Last, the HTML goes through sanitize-html with a list of the tags and attributes
 *   Markdown makes: whatever the steps above miss, it drops.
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
}

/** What the renderer is handed beside the text. */
type Env = {
	place: Place;
	/** The blocks of code already coloured, as HTML. */
	coloured: Map<Token, string>;
	/** The marks that stand for the blocks drawn. */
	marks: Map<Token, string>;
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
	const md = MarkdownIt({ html: false, linkify: true, typographer: false });

	md.core.ruler.push('forge', (state) => {
		const place = (state.env as Env).place;
		const used = new Map<string, number>();
		const tokens = state.tokens;
		for (let i = 0; i < tokens.length; i++) {
			const token = tokens[i];
			if (token.type === 'heading_open') {
				const base = slug(inlineText(tokens[i + 1])) || 'section';
				const count = used.get(base) ?? 0;
				used.set(base, count + 1);
				token.attrSet('id', `md-${count === 0 ? base : `${base}-${count}`}`);
			}
			if (token.type === 'th_open' || token.type === 'td_open') {
				const style = attr(token, 'style');
				if (style) {
					const align = /text-align:(left|right|center)/.exec(style)?.[1];
					token.attrs = (token.attrs ?? []).filter(([name]) => name !== 'style');
					if (align) token.attrSet('class', `align-${align}`);
				}
			}
			for (const child of token.children ?? []) {
				if (child.type === 'link_open') rewriteLink(child, place);
				if (child.type === 'image') rewriteImage(child, place);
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

	md.renderer.rules.image = (tokens, idx, options, env, self) => {
		const token = tokens[idx];
		const src = attr(token, 'src') ?? '';
		const alt = self.renderInlineAsText(token.children ?? [], options, env);
		if (OUTSIDE.test(src) || src.startsWith('//')) {
			// An image from elsewhere would be loaded by every reader's browser: a link to it
			// is loaded only by those who follow it.
			return `<a href="${md.utils.escapeHtml(src)}" rel="nofollow noopener noreferrer">${md.utils.escapeHtml(alt || src)}</a>`;
		}
		if (src === '') return md.utils.escapeHtml(alt);
		token.attrSet('alt', alt);
		return `<img src="${md.utils.escapeHtml(src)}" alt="${md.utils.escapeHtml(alt)}">`;
	};

	return md;
}

function rewriteLink(token: Token, place: Place) {
	const link = (attr(token, 'href') ?? '').trim();
	if (link.startsWith('#')) {
		token.attrSet('href', link.length > 1 ? `#md-${link.slice(1)}` : '#');
		return;
	}
	if (OUTSIDE.test(link) || link.startsWith('//')) {
		token.attrSet('rel', 'nofollow noopener noreferrer');
		return;
	}
	if (SCHEME.test(link)) {
		removeAttr(token, 'href');
		return;
	}
	const target = resolveLink(link, place.dir);
	if (!target) {
		removeAttr(token, 'href');
		return;
	}
	const view = target.dir ? 'tree' : 'blob';
	let hash = target.hash;
	if (!target.dir && languageOf(target.path) === 'markdown') {
		// The page of a Markdown file shows it rendered: a heading's id has the forge's prefix,
		// and a line is on the page of its code.
		if (/^#L\d+/.test(hash)) hash = `?view=code${hash}`;
		else if (hash.length > 1) hash = `#md-${hash.slice(1)}`;
	}
	token.attrSet('href', href({ repo: place.repo, view, rev: place.rev, path: target.path }) + hash);
}

function rewriteImage(token: Token, place: Place) {
	const src = (attr(token, 'src') ?? '').trim();
	if (OUTSIDE.test(src) || src.startsWith('//') || /^data:image\//i.test(src)) return;
	if (SCHEME.test(src)) {
		token.attrSet('src', '');
		return;
	}
	const target = resolveLink(src, place.dir);
	token.attrSet(
		'src',
		target && !target.dir
			? href({ repo: place.repo, view: 'raw', rev: place.rev, path: target.path })
			: ''
	);
}

/** An attribute of a token, as text. */
function attr(token: Token, name: string): string | null {
	const value = token.attrGet(name);
	return value === null ? null : String(value);
}

function removeAttr(token: Token, name: string) {
	token.attrs = (token.attrs ?? []).filter(([attr]) => attr !== name);
}

const SANITIZE: sanitizeHtml.IOptions = {
	allowedTags: [
		'h1',
		'h2',
		'h3',
		'h4',
		'h5',
		'h6',
		'p',
		'a',
		'img',
		'ul',
		'ol',
		'li',
		'blockquote',
		'pre',
		'code',
		'span',
		'em',
		'strong',
		's',
		'del',
		'hr',
		'br',
		'table',
		'thead',
		'tbody',
		'tr',
		'th',
		'td'
	],
	allowedAttributes: {
		a: ['href', 'title', 'rel'],
		img: ['src', 'alt', 'title'],
		h1: ['id'],
		h2: ['id'],
		h3: ['id'],
		h4: ['id'],
		h5: ['id'],
		h6: ['id'],
		th: ['class'],
		td: ['class'],
		ol: ['start'],
		code: ['class'],
		span: ['class']
	},
	allowedClasses: {
		th: ['align-left', 'align-right', 'align-center'],
		td: ['align-left', 'align-right', 'align-center'],
		code: [/^language-[\w-]+$/],
		span: [/^tk-[a-z-]+$/, /^fs-[ibu]$/]
	},
	allowedSchemes: ['http', 'https', 'mailto'],
	allowedSchemesByTag: { img: ['data'] },
	allowProtocolRelative: false,
	disallowedTagsMode: 'escape'
};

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
	const env: Env = { place, coloured: new Map(), marks: new Map() };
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
	let html = sanitizeHtml(renderer.renderer.render(tokens, renderer.options, env), SANITIZE);
	for (const [mark, drawing] of drawings) html = html.replace(mark, () => drawing);
	return html;
}
