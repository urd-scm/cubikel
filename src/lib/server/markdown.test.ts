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

	it('writes raw HTML as text, never as HTML', async () => {
		const html = await render(
			'<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\nInline <b onclick="x()">b</b> <iframe src="https://evil.example"></iframe>'
		);
		expect(html).not.toMatch(/<script/i);
		expect(html).not.toMatch(/<img/i);
		expect(html).not.toMatch(/<b[ >]/i);
		expect(html).not.toMatch(/<iframe/i);
		expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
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
		expect(html).toContain('id="md-b-x-b-y"');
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
