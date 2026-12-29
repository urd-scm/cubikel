import { expect, test } from '@playwright/test';
import { expectInert, watch } from './helpers';

test('a source is highlighted, its lines numbered and each one linked', async ({ page }) => {
	const seen = watch(page);
	await page.goto('/fixture/blob/main/src/big.rs');
	await expect(page.locator('main header')).toContainText('rust');
	const rows = page.locator('.code .row');
	await expect(rows).toHaveCount(1999);
	await expect(page.locator('.code .tk-keyword').first()).toBeVisible();
	// A comment holds `<tag>`: shown as text.
	await expect(rows.nth(7)).toContainText('"quoted" <tag> & more');
	await page.locator('#L12 a').click();
	await expect(page).toHaveURL('/fixture/blob/main/src/big.rs#L12');
	await expectInert(page, seen);
});

test('a file links to its raw bytes and its history', async ({ page, request }) => {
	await page.goto('/fixture/blob/main/src/main.rs');
	await expect(page.getByRole('link', { name: 'Raw' })).toHaveAttribute(
		'href',
		'/fixture/raw/main/src/main.rs'
	);
	const raw = await request.get('/fixture/raw/main/src/main.rs');
	expect(raw.headers()['content-type']).toBe('text/plain; charset=utf-8');
	expect(await raw.text()).toContain('hello from main');
	await page.getByRole('link', { name: 'History', exact: true }).last().click();
	await expect(page).toHaveURL('/fixture/log/main/src/main.rs');
	await expect(page.locator('main')).toContainText('Change main while the feature is made');
});

test('a binary file is named, not shown, and can be downloaded', async ({ page, request }) => {
	await page.goto('/fixture/blob/main/assets/blob.bin');
	await expect(page.locator('main')).toContainText('A binary file, not shown.');
	const raw = await request.get('/fixture/raw/main/assets/blob.bin');
	expect(raw.headers()['content-type']).toBe('application/octet-stream');
	expect(raw.headers()['content-disposition']).toContain('attachment');
	expect((await raw.body()).length).toBe(4096);
});

test('a file too large to show says how large it is and what the forge shows', async ({ page }) => {
	await page.goto('/fixture/blob/main/assets/large.txt');
	await expect(page.locator('main')).toContainText(
		'This file is 2.5 MiB: the forge shows files up to 1.0 MiB.'
	);
	await expect(page.locator('.code')).toHaveCount(0);
});

test('a long file is shown whole', async ({ page }) => {
	await page.goto('/fixture/blob/main/assets/numbers.txt');
	await expect(page.locator('.code .row')).toHaveCount(12000);
	await expect(page.locator('#L12000')).toContainText('11999');
});

test('an image is shown from its raw bytes', async ({ page }) => {
	await page.goto('/fixture/blob/main/assets/logo.png');
	const image = page.locator('main img');
	await expect(image).toHaveAttribute('src', '/fixture/raw/main/assets/logo.png');
	expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test('a symbolic link names its target', async ({ page }) => {
	await page.goto('/fixture/blob/main/src/readme-link');
	await expect(page.locator('main')).toContainText('A symbolic link to ../README.md.');
});

test('a file that is not UTF-8 is shown, and says so', async ({ page }) => {
	await page.goto('/fixture/blob/main/hostile/latin1.txt');
	await expect(page.locator('main')).toContainText('not UTF-8');
	await expect(page.locator('.code .row')).toHaveCount(2);
});

test('an HTML file is shown as code', async ({ page }) => {
	const seen = watch(page);
	await page.goto('/fixture/blob/main/hostile/page.html');
	await expect(page.locator('.code')).toContainText('<script>alert("html")</script>');
	await expectInert(page, seen);
	await expect(page.getByRole('navigation', { name: 'Views of the file' })).toHaveCount(0);
});

test('a Markdown file is shown rendered, and its code one click away', async ({ page }) => {
	const seen = watch(page);
	await page.goto('/fixture/tree/main');
	await page.getByRole('link', { name: 'README.md', exact: true }).first().click();
	await expect(page).toHaveURL('/fixture/blob/main/README.md');
	await expect(page.getByRole('heading', { name: 'Fixture', exact: true })).toBeVisible();
	await expect(page.locator('.code')).toHaveCount(0);
	const views = page.getByRole('navigation', { name: 'Views of the file' });
	await expect(views.locator('[aria-current="page"]')).toHaveText('Preview');
	await expectInert(page, seen);

	await views.getByRole('link', { name: 'Code' }).click();
	await expect(page).toHaveURL('/fixture/blob/main/README.md?view=code');
	await expect(page.locator('.code .row').first()).toHaveText(/# Fixture/);
	await expect(views.locator('[aria-current="page"]')).toHaveText('Code');
	await page.locator('#L1 a').click();
	await expect(page).toHaveURL('/fixture/blob/main/README.md?view=code#L1');
	await views.getByRole('link', { name: 'Preview' }).click();
	await expect(page).toHaveURL('/fixture/blob/main/README.md');
});

test('links of a rendered file go from its own folder', async ({ page }) => {
	await page.goto('/fixture/blob/main/guide/introduction.md');
	await page.locator('.prose').getByRole('link', { name: 'README' }).click();
	await expect(page).toHaveURL('/fixture/blob/main/README.md');
});

test('a file at an older revision shows what it held then', async ({ page }) => {
	await page.goto('/fixture/blob/tag%23v0.1/src/main.rs');
	await expect(page.locator('.code')).toContainText('hello from the fixture');
});

test('a flowchart is drawn, without a script, beside its source', async ({ page }) => {
	const seen = watch(page);
	await page.goto('/fixture/blob/main/guide/introduction.md');
	const drawing = page.getByRole('img', {
		name: 'Flowchart: Write to Land (alert(1)checked); Land to main.'
	});
	await expect(drawing).toBeVisible();
	await expect(drawing.locator('.fc-node')).toHaveCount(3);
	await expect(page.locator('.diagram pre')).toBeHidden();
	await page.getByText('Source of the diagram').click();
	await expect(page.locator('.diagram pre')).toContainText('flowchart LR');
	expect(await page.locator('[style]').count()).toBe(0);
	await expectInert(page, seen);
});

test.describe('a code block of a rendered file', () => {
	const GUIDE = '/fixture/blob/main/guide/introduction.md';
	const CODE = 'echo one &&\n  echo two';

	test('is copied by a button that shows under the pointer', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		const seen = watch(page);
		await page.goto(GUIDE);
		const block = page.locator('.copyable', { hasText: 'echo one' });
		const button = block.locator('button');
		await expect(button).toHaveCSS('opacity', '0');
		await block.hover();
		await expect(button).toHaveCSS('opacity', '1');
		await button.click();
		await expect(button).toHaveAccessibleName('Copied');
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(CODE);
		await expect(button).toHaveAccessibleName('Copy');
		await expectInert(page, seen);
	});

	test('is selected and copied on a page without a clipboard', async ({ page }) => {
		await page.addInitScript(() =>
			Object.defineProperty(navigator, 'clipboard', { value: undefined })
		);
		await page.goto(GUIDE);
		const block = page.locator('.copyable', { hasText: 'echo one' });
		await block.hover();
		await block.getByRole('button', { name: 'Copy' }).click();
		await expect(block.getByRole('button', { name: 'Copied' })).toBeVisible();
		expect((await page.evaluate(() => getSelection()!.toString())).trim()).toBe(CODE);
	});

	test('is there without scripts, with no button', async ({ browser, baseURL }) => {
		const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
		const page = await context.newPage();
		await page.goto(GUIDE);
		await expect(page.locator('.prose pre', { hasText: 'echo one' })).toBeVisible();
		await expect(page.locator('.prose button')).toHaveCount(0);
		await context.close();
	});
});
