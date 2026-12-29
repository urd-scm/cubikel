import { expect, test, type Page } from '@playwright/test';
import { expectInert, gitId, watch } from './helpers';

/** The button that says which revision the page is at, and opens the menu. */
const button = (page: Page) => page.getByRole('button', { name: /^Revision/ });
const menu = (page: Page) => page.getByRole('group', { name: 'Revision' });

/** Opens the menu and asks for a revision by its name or id. */
async function ask(page: Page, revision: string) {
	await button(page).click();
	await menu(page).getByLabel('Name or id').fill(revision);
	await menu(page).getByRole('button', { name: 'Go' }).click();
}

test('the menu opens under its button, and closes on Escape or a click elsewhere', async ({
	page
}) => {
	const seen = watch(page);
	await page.goto('/fixture/tree/main/src');
	await expect(button(page)).toContainText('main');
	await expect(menu(page)).toBeHidden();
	await button(page).click();
	await expect(menu(page)).toBeVisible();
	const [under, over] = [await button(page).boundingBox(), await menu(page).boundingBox()];
	if (!under || !over) throw new Error('the menu or its button has no box');
	expect(over.y - (under.y + under.height)).toBeGreaterThanOrEqual(0);
	expect(over.y - (under.y + under.height)).toBeLessThan(12);
	expect(Math.abs(over.x - under.x)).toBeLessThan(2);
	await page.keyboard.press('Escape');
	await expect(menu(page)).toBeHidden();
	await button(page).click();
	await page.mouse.click(5, 5);
	await expect(menu(page)).toBeHidden();
	await expectInert(page, seen);
});

test('the menu lists main first, then refs and tags, and marks the one shown', async ({ page }) => {
	await page.goto('/fixture/tree/main/src');
	await button(page).click();
	const links = menu(page).getByRole('link');
	await expect(links.first()).toHaveText('main');
	await expect(menu(page).locator('[aria-current="true"]')).toHaveText(['main']);
	await expect(menu(page).getByRole('link', { name: 'both', exact: true })).toHaveCount(2);
	await expect(menu(page).getByRole('link', { name: 'All refs' })).toHaveAttribute(
		'href',
		'/fixture/refs'
	);
	await expect(menu(page).getByRole('link', { name: 'All tags' })).toHaveAttribute(
		'href',
		'/fixture/tags'
	);
	await menu(page).getByRole('link', { name: 'feature/nested-name' }).click();
	await expect(page).toHaveURL('/fixture/tree/feature%2Fnested-name/src');
	await expect(button(page)).toContainText('feature/nested-name');
});

test('choosing in the menu keeps the file, the folder or the history shown', async ({ page }) => {
	for (const [from, to] of [
		['/fixture/blob/main/README.md', '/fixture/blob/tag%23v1.0/README.md'],
		['/fixture/log/main/src', '/fixture/log/tag%23v1.0/src']
	]) {
		await page.goto(from);
		await button(page).click();
		await menu(page).getByRole('link', { name: 'v1.0' }).click();
		await expect(page).toHaveURL(to);
		await button(page).click();
		await expect(menu(page).locator('[aria-current="true"]')).toHaveText(['v1.0']);
	}
});

test('the menu fits a phone, opened from the keyboard', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 640 });
	for (const url of ['/fixture', '/fixture/log/main/src']) {
		await page.goto(url);
		await button(page).focus();
		await page.keyboard.press('Enter');
		const box = await menu(page).boundingBox();
		if (!box) throw new Error('the menu has no box');
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(360);
		expect(box.y).toBeGreaterThanOrEqual(0);
		expect(box.y + box.height).toBeLessThanOrEqual(640);
	}
});

test('a repository without history has no menu', async ({ page }) => {
	await page.goto('/empty');
	await expect(button(page)).toHaveCount(0);
});

test('a ref name typed in the picker opens the same view at that ref', async ({ page }) => {
	await page.goto('/fixture/tree/main/src');
	await ask(page, 'feature/nested-name');
	await expect(page).toHaveURL('/fixture/tree/feature%2Fnested-name/src');
});

test('a tag, a prefix of an id and a git commit id are taken too', async ({ page }) => {
	await page.goto('/fixture/log/main');
	await ask(page, 'v0.1');
	await expect(page).toHaveURL('/fixture/log/v0.1');
	await expect(page.locator('ol.rail > li')).toHaveCount(1);

	await page.goto('/fixture/changeset/main');
	const full = new URL(page.url()).pathname.split('/').pop() ?? '';
	await page.goto('/fixture');
	await ask(page, full.slice(0, 10));
	await expect(page).toHaveURL(`/fixture/tree/${full}`);

	await ask(page, `git#${gitId('v0.1')}`);
	await expect(page).toHaveURL(/\/fixture\/tree\/[0-9a-f]{64}$/);
	await expect(page.getByRole('link', { name: 'LICENSE', exact: true })).toBeVisible();
	await expect(page.locator('main')).toContainText('Start the fixture');
});

test('a revision the repository lacks says so', async ({ page }) => {
	await page.goto('/fixture');
	await ask(page, 'no-such-ref');
	await expect(page.locator('main')).toContainText('no-such-ref');
	expect((await page.request.get(page.url())).status()).toBe(404);
});

test('a name that is both a ref and a tag lists the ways to name each', async ({ page }) => {
	const response = await page.goto('/fixture/tree/both');
	expect(response?.status()).toBe(404);
	await expect(page.locator('main')).toContainText('both names more than one changeset.');
	const choices = page.locator('ul.choices a');
	await expect(choices).toHaveCount(2);
	await expect(choices.nth(0)).toHaveAttribute('href', '/fixture/tree/ref%23both');
	await expect(choices.nth(1)).toHaveAttribute('href', '/fixture/tree/tag%23both');
	await choices.nth(0).click();
	await expect(page.locator('main')).toContainText('Start the fixture');
});
