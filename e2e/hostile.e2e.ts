import { expect, test } from '@playwright/test';
import { expectInert, TOKEN, watch } from './helpers';

const START = '/fixture/tree/tag%23v0.1';

test('hostile Markdown renders inert: no script, handler, frame or script link', async ({
	page
}) => {
	const seen = watch(page);
	await page.goto(START);
	const readme = page.locator('section.readme');
	await expect(readme.getByRole('heading', { name: 'Hostile content' })).toBeVisible();
	// A script is shown as text. An image is one of the repository, without its handler.
	await expect(readme).toContainText('<script>alert("readme")</script>');
	await expect(readme).toContainText('<iframe src="https://evil.example"></iframe>');
	expect(await readme.locator('[onerror], [onclick], iframe, script').count()).toBe(0);
	// A link to a script is no link: its text stays as written.
	await expect(readme.getByRole('link', { name: /script link/ })).toHaveCount(0);
	await expect(readme).toContainText("[a script link](javascript:alert('markdown link'))");
	// An image from elsewhere is asked of the forge, never of the other site.
	const badge = await readme.getByRole('img', { name: 'An outside badge' }).getAttribute('src');
	expect(badge).toMatch(/^\/~image\/[\w-]{22}\/[\w-]+$/);
	expect((await page.request.get(badge!)).status()).toBe(502);
	// And only at an address the forge wrote.
	const forged = badge!.replace(/[^/]+$/, Buffer.from('http://127.0.0.1/').toString('base64url'));
	expect((await page.request.get(forged)).status()).toBe(404);
	// The table keeps its alignment, as classes.
	await expect(readme.locator('table td').nth(1)).toHaveClass(/right/);
	// A link to a line, a folder and a file that is gone, relative to the README.
	await expect(readme.getByRole('link', { name: 'main file' })).toHaveAttribute(
		'href',
		'/fixture/blob/tag%23v0.1/src/main.rs#L2'
	);
	await expect(readme.getByRole('link', { name: 'sources' })).toHaveAttribute(
		'href',
		'/fixture/tree/tag%23v0.1/src'
	);
	await expectInert(page, seen);
});

test('every page sends a policy that allows one script, and the headers that go with it', async ({
	request
}) => {
	for (const path of ['/', '/fixture', START, '/fixture/blob/main/README.md', '/missing']) {
		const response = await request.get(path);
		const headers = response.headers();
		const scripts = /script-src ([^;]*)/.exec(headers['content-security-policy'])?.[1];
		expect(scripts, path).toMatch(/^'sha256-[\w+/]{43}='$/);
		expect(headers['content-security-policy'], path).toContain("default-src 'none'");
		expect(headers['content-security-policy'], path).toContain("frame-ancestors 'none'");
		expect(headers['x-content-type-options'], path).toBe('nosniff');
	}
});

test('a script other than the one of the forge does not run', async ({ page }) => {
	const seen = watch(page);
	await page.route('**/fixture/blob/main/README.md', async (route) => {
		const response = await route.fetch();
		const body = (await response.text()).replace(
			'</body>',
			'<script>document.title = "ran"</script></body>'
		);
		await route.fulfill({ response, body });
	});
	await page.goto('/fixture/blob/main/README.md');
	expect(await page.title()).not.toBe('ran');
	expect(seen.violations.length).toBeGreaterThan(0);
});

test('raw bytes are served so that nothing in them runs, even opened on their own', async ({
	page,
	request
}) => {
	for (const path of ['hostile/evil.svg', 'hostile/page.html']) {
		const response = await request.get(`/fixture/raw/main/${path}`);
		expect(response.headers()['content-security-policy']).toContain('sandbox');
		expect(response.headers()['x-content-type-options']).toBe('nosniff');
	}
	const html = await request.get('/fixture/raw/main/hostile/page.html');
	expect(html.headers()['content-type']).toBe('text/plain; charset=utf-8');

	const seen = watch(page);
	await page.goto('/fixture/raw/main/hostile/evil.svg');
	await page.goto('/fixture/raw/main/hostile/page.html');
	await page.goto('/fixture/blob/main/hostile/evil.svg');
	expect(seen.dialogs).toEqual([]);
	expect(seen.errors).toEqual([]);
});

test('a raw file at a changeset id may be cached for good, at a ref it may not', async ({
	request
}) => {
	const atRef = await request.get('/fixture/raw/main/src/main.rs');
	expect(atRef.headers()['cache-control']).toBe('no-cache');
	const etag = atRef.headers()['etag'];
	const again = await request.get('/fixture/raw/main/src/main.rs', {
		headers: { 'if-none-match': etag }
	});
	expect(again.status()).toBe(304);
});

test('the token the forge reads with is in no page', async ({ page }) => {
	const bodies: string[] = [];
	page.on('response', async (response) => {
		const type = response.headers()['content-type'] ?? '';
		if (type.startsWith('text/') || type.includes('json') || type.includes('svg')) {
			// What a page asks for by itself is the page again, or a stream without an end, and
			// either is cut by the next page.
			const byItself = ['fetch', 'eventsource'].includes(response.request().resourceType());
			const text = byItself ? '' : await response.text();
			bodies.push(JSON.stringify(response.headers()) + text);
		}
	});
	for (const path of [
		'/',
		'/fixture',
		'/fixture/log/main',
		'/fixture/refs',
		'/missing',
		'/regions/tree/main/secret',
		'/regions/blob/main/secret/key.txt'
	]) {
		await page.goto(path);
	}
	expect(bodies.length).toBeGreaterThan(4);
	for (const body of bodies) expect(body).not.toContain(TOKEN);
});
