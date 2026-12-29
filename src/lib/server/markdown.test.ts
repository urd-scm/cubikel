import { describe, expect, it } from 'vitest';
import { renderMarkdown, resolveLink } from './markdown';

const at = { repo: 'urd', rev: 'main', dir: 'manual' };
const render = (source: string) => renderMarkdown(source, at);

describe('a README rendered', () => {
	it('renders ordinary Markdown', async () => {
		const html = await render('# Title\n\nSome *text* and `code`.\n\n- one\n- two\n');
		expect(html).toContain('<h1 id="md-title">Title</h1>');
		expect(html).toContain('<em>text</em>');
		expect(html).toContain('<code>code</code>');
		expect(html).toContain('<li>one</li>');
	});

	it('drops links and images to dangerous schemes', async () => {
		for (const source of [
			'[x](javascript:alert(1))',
			'[x](JAVASCRIPT:alert(1))',
			'[x](jav&#x61;script:alert(1))',
			'[x](  javascript:alert(1))',
			'<javascript:alert(1)>',
			'[x](vbscript:msgbox(1))',
			'[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
			'![x](javascript:alert(1))',
			'[x](file:///etc/passwd)'
		]) {
			const html = await render(source);
			expect(html, source).not.toMatch(/href="\s*(javascript|vbscript|data|file):/i);
			expect(html, source).not.toMatch(/src="\s*(javascript|vbscript|data|file):/i);
		}
	});

	it('keeps outside links, marked as such', async () => {
		const html = await render('[site](https://example.com/a?b=1&c=2)');
		expect(html).toContain('href="https://example.com/a?b=1&amp;c=2"');
		expect(html).toContain('rel="nofollow noopener noreferrer"');
	});

	it('links paths of the repository to its pages at the same revision', async () => {
		expect(await render('[guide](guide.md)')).toContain('href="/urd/blob/main/manual/guide.md"');
		expect(await render('[src](../src/main.rs#L3)')).toContain(
			'href="/urd/blob/main/src/main.rs#L3"'
		);
		expect(await render('[top](/README.md)')).toContain('href="/urd/blob/main/README.md"');
		expect(await render('[dir](../src/)')).toContain('href="/urd/tree/main/src"');
		expect(await render('[a b](my%20file.txt)')).toContain(
			'href="/urd/blob/main/manual/my%20file.txt"'
		);
	});

	it('links a heading of another Markdown file as that file names it, and a line as code', async () => {
		expect(await render('[a](guide.md#set-up)')).toContain(
			'href="/urd/blob/main/manual/guide.md#md-set-up"'
		);
		expect(await render('[a](guide.md#L12)')).toContain(
			'href="/urd/blob/main/manual/guide.md?view=code#L12"'
		);
	});

	it('shows images of the repository from their raw bytes', async () => {
		expect(await render('![logo](img/logo.png)')).toContain(
			'src="/urd/raw/main/manual/img/logo.png"'
		);
	});

	it('shows outside images as links, since the page loads nothing from elsewhere', async () => {
		const html = await render('![badge](https://img.example/badge.svg)');
		expect(html).not.toContain('<img');
		expect(html).toContain('href="https://img.example/badge.svg"');
		expect(html).toContain('badge');
	});

	it('keeps anchors within the page', async () => {
		expect(await render('[see](#usage)')).toContain('href="#md-usage"');
	});

	it('aligns table columns with classes, not inline styles', async () => {
		const html = await render('| a | b |\n|:--|--:|\n| 1 | 2 |\n');
		expect(html).toContain('<table>');
		expect(html).not.toContain('style=');
		expect(html).toContain('class="align-right"');
	});

	it('gives headings ids that stay out of the way of the page', async () => {
		const html = await render('## Getting started\n\n## Getting started\n\n## <b>x</b> & y');
		expect(html).toContain('id="md-getting-started"');
		expect(html).toContain('id="md-getting-started-1"');
		expect(html).toContain('id="md-x-y"');
	});

	it('does not link a path out of the repository', async () => {
		expect(await render('[up](../../../etc/passwd)')).not.toContain('href="/urd/blob/main/../');
	});
});

describe('relative links', () => {
	it('resolves against the directory of the README', () => {
		expect(resolveLink('a.md', 'manual')).toEqual({ path: 'manual/a.md', dir: false, hash: '' });
		expect(resolveLink('./a/b/', 'manual')).toEqual({ path: 'manual/a/b', dir: true, hash: '' });
		expect(resolveLink('../x#frag', 'manual/sub')).toEqual({
			path: 'manual/x',
			dir: false,
			hash: '#frag'
		});
		expect(resolveLink('/x', 'manual')).toEqual({ path: 'x', dir: false, hash: '' });
		expect(resolveLink('..', 'manual')).toEqual({ path: '', dir: true, hash: '' });
		expect(resolveLink('../..', 'manual')).toBeNull();
		expect(resolveLink('a?b=1', '')).toEqual({ path: 'a', dir: false, hash: '' });
		expect(resolveLink('%zz', '')).toBeNull();
	});
});

describe('the blocks of code of a README', () => {
	it('are coloured in the language they name', async () => {
		const html = await render(
			'```rust\nfn main() {}\n```\n\n- in a list\n\n  ```ts\n  const a = 1;\n  ```\n'
		);
		expect(html).toMatch(/<pre><code class="language-rust"><span class="tk-[a-z-]+">fn<\/span>/);
		expect(html).toMatch(/<code class="language-ts"><span class="tk-[a-z-]+">const<\/span>/);
		expect(html).not.toContain('style=');
	});
	it('stay plain without a language, or with one the forge does not know', async () => {
		expect(await render('```\nfn a < b\n```\n')).toBe('<pre><code>fn a &lt; b\n</code></pre>\n');
		expect(await render('```mermaid\na --> b\n```\n')).toBe(
			'<pre><code class="language-mermaid">a --&gt; b\n</code></pre>\n'
		);
	});
	it('keep what they hold as text, and their name as a name', async () => {
		const html = await render(
			'```js "><img src=x>\nconst s = "</span></code><script>alert(1)</script>";\n```\n'
		);
		expect(html).not.toMatch(/<script|<img/);
		expect(html).toContain('&lt;script&gt;');
		expect(html).toContain('<code class="language-js">');
	});
	it('are plain past the most a README may have coloured', async () => {
		const long = '// x\n'.repeat(30_000);
		const html = await render('```js\n' + long + '```\n\n```js\nlet a;\n```\n');
		expect(html.indexOf('<span')).toBeGreaterThan(long.length);
	});
});

describe('the flowcharts of a README', () => {
	it('are drawn, with their source beside', async () => {
		const html = await render('- a\n\n  ```mermaid\n  flowchart LR\n  A --> B\n  ```\n\nAfter.\n');
		expect(html).toMatch(
			/<li>[\s\S]*<figure class="diagram">[\s\S]*<svg [\s\S]*<\/figure>[\s\S]*<\/li>/
		);
		expect(html).toContain('<pre><code>flowchart LR\nA --&gt; B\n</code></pre>');
		expect(html).toContain('<p>After.</p>');
		expect(html).not.toContain('style=');
	});
	it('show as text when they are not read', async () => {
		const html = await render('```mermaid\nsequenceDiagram\nA->>B: hi\n```\n');
		expect(html).toBe(
			'<pre><code class="language-mermaid">sequenceDiagram\nA-&gt;&gt;B: hi\n</code></pre>\n'
		);
	});
});

describe('the HTML in a README', () => {
	it('is kept when it lays out text', async () => {
		const html = await render(
			'<div align="center">\n\n# Title\n\n<kbd>Ctrl</kbd> H<sub>2</sub>O\n\n</div>\n\n<details open>\n<summary>More</summary>\n\nSome *text*.\n\n</details>\n'
		);
		expect(html).toContain('<div class="align-center">');
		expect(html).toContain('<h1 id="md-title">Title</h1>');
		expect(html).toContain('<kbd>Ctrl</kbd> H<sub>2</sub>O');
		expect(html).toMatch(/<details open(="")?>\s*<summary>More<\/summary>/);
		expect(html).toContain('<em>text</em>');
	});

	it('follows the rules of Markdown for links, images and names', async () => {
		expect(await render('<a href="guide.md#set-up">x</a>')).toContain(
			'<a href="/urd/blob/main/manual/guide.md#md-set-up">x</a>'
		);
		expect(await render('<a href="https://a.example/">x</a>')).toContain(
			'<a href="https://a.example/" rel="nofollow noopener noreferrer">x</a>'
		);
		expect(await render('<a name="top"></a> <a href="#top">up</a>')).toMatch(
			/<a id="md-top"><\/a> <a href="#md-top">up<\/a>/
		);
		expect(await render('<img src="logo.png" alt="Logo" width="159px" align="right">')).toMatch(
			/<img (?=[^>]*src="\/urd\/raw\/main\/manual\/logo\.png")(?=[^>]*alt="Logo")(?=[^>]*width="159")(?=[^>]*class="float-right")[^>]*>/
		);
	});

	it('shows an outside image as a link, or as its text inside one', async () => {
		expect(await render('<img src="https://x.example/a/logo.png">')).toContain(
			'<a href="https://x.example/a/logo.png" rel="nofollow noopener noreferrer">logo.png</a>'
		);
		for (const source of [
			'<a href="https://a.example/"><img src="https://x.example/b.svg" alt="CI"></a>',
			'[![CI](https://x.example/b.svg)](https://a.example/)'
		]) {
			expect(await render(source), source).toMatch(
				/<a href="https:\/\/a\.example\/" rel="[^"]+"><span>CI<\/span><\/a>/
			);
		}
	});

	it('shows an outside image at the address the forge gives it', async () => {
		const outsideImage = (url: string) =>
			url.startsWith('https://x.example/') ? `/~image/${url.length}` : null;
		const show = (text: string) =>
			renderMarkdown(text, { repo: 'urd', rev: 'main', dir: '', outsideImage });
		const src = 'https://x.example/b.svg?a=1&b=2';
		expect(await show(`[![CI](${src})](https://a.example/)`)).toMatch(
			new RegExp(`<a href="https://a.example/"[^>]*><img [^>]*src="/~image/${src.length}"`)
		);
		expect(await show('<img src="//x.example/b.svg" height="20">')).toContain('src="/~image/23"');
		expect(
			await show(
				'<picture><source media="(prefers-color-scheme: dark)" srcset="https://x.example/d.png 2x"><img src="l.png"></picture>'
			)
		).toContain('srcset="/~image/23"');
		expect(await show('![Other](https://y.example/c.png)')).toContain('>Other</a>');
	});

	it('chooses between the images of a picture for the colours of the page', async () => {
		const html = await render(
			'<picture><source media="(prefers-color-scheme: dark)" srcset="dark.png 2x"><source media="(min-width: 1px)" srcset="wide.png"><source media="(prefers-color-scheme: dark)" srcset="https://x.example/d.png"><img src="light.png" alt="Logo"></picture>'
		);
		expect(html).toContain('srcset="/urd/raw/main/manual/dark.png"');
		expect(html).not.toMatch(/wide\.png|x\.example/);
		expect(html).toContain('src="/urd/raw/main/manual/light.png"');
	});

	it('aligns with classes, and drops every other style', async () => {
		const html = await render(
			'<p style="color:red; text-align: center; position:fixed">a</p>\n\n<center>b</center>\n\n<p align="justify" class="picture tabs">c</p>'
		);
		expect(html).toContain('<p class="align-center">a</p>');
		expect(html).toContain('<div class="align-center">b</div>');
		expect(html).toContain('<p>c</p>');
		expect(html).not.toMatch(/style=|picture/);
	});

	it('shows any other tag as it was written, and drops comments', async () => {
		const html = await render('Vec<T> and <unknown a="b">x</unknown>\n\n<!-- hidden -->\n\nend');
		expect(html).toContain('Vec&lt;T&gt;');
		expect(html).toContain('&lt;unknown a="b"&gt;x&lt;/unknown&gt;');
		expect(html).not.toContain('hidden');
	});

	it('never runs, loads, submits or covers anything', async () => {
		for (const source of [
			'<script>alert(1)</script>',
			'<ScRiPt src=//evil.example/x.js></sCrIpT>',
			'<img src=x onerror=alert(1)>',
			'<img src="javascript:alert(1)">',
			'<img src="x" srcset="https://evil.example/x.png">',
			'<b onclick="x()">b</b>',
			'<details ontoggle=alert(1) open><summary onclick=a()>x</summary></details>',
			'<a href="javascript:alert(1)">x</a>',
			'<a href="java\tscript:alert(1)">x</a>',
			'<a href=" &#106;avascript:alert(1)">x</a>',
			'<a href="data:text/html,<script>alert(1)</script>">x</a>',
			'<a href="x" target="_top" ping="https://evil.example" download>x</a>',
			'<iframe src="https://evil.example"></iframe>',
			'<svg onload=alert(1)><script>alert(1)</script></svg>',
			'<math><mtext><style><img src=x onerror=alert(1)></style></mtext></math>',
			'<form action="https://evil.example"><input name=q><button>go</button></form>',
			'<style>body{display:none}</style>',
			'<link rel=stylesheet href="https://evil.example/x.css">',
			'<meta http-equiv=refresh content="0;url=https://evil.example">',
			'<base href="https://evil.example/">',
			'<object data="https://evil.example"></object><embed src="https://evil.example">',
			'<div style="background:url(https://evil.example/x)">x</div>',
			'<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
			'<textarea><img src=x onerror=alert(1)></textarea>',
			'<p title="&quot;><img src=x onerror=alert(1)>">x</p>'
		]) {
			const html = await render(source);
			const tags = [...html.matchAll(/<([a-zA-Z][\w-]*)((?:"[^"]*"|[^>"])*)>/g)];
			for (const [whole, name, attributes] of tags) {
				expect(name, source).toMatch(/^(a|b|br|details|div|img|p|span|summary)$/);
				const bare = attributes.replace(/"[^"]*"/g, '""');
				expect(bare, source).not.toMatch(/\bon\w+|style|target|ping|download|srcset/);
				expect(whole, source).not.toMatch(/(src|href)="\s*(javascript|data|\/\/)/i);
				if (name === 'img') expect(whole, source).toContain('src="/urd/raw/');
			}
		}
	});

	it('cannot end an element of the page, nor leave one of its own open', async () => {
		for (const source of [
			'</div></section></main></body>after',
			'<div><details><b>open',
			'<table><tr><td></div></table></div>x',
			'- a\n\n  </ul></div>\n\n- b'
		]) {
			const html = await render(source);
			const open: string[] = [];
			for (const [, end, name] of html.matchAll(/<(\/?)([a-z][a-z0-9]*)[^>]*>/g)) {
				if (['br', 'hr', 'img', 'source'].includes(name)) continue;
				if (end) expect(open.pop(), `${source} → ${html}`).toBe(name);
				else open.push(name);
			}
			expect(open, source).toEqual([]);
		}
	});
});
