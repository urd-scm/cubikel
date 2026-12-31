import { expect, test, type Page } from '@playwright/test';
import { aName, openPage, signUp } from './people';
import { Worker } from './work';

/** Reloads the page until `check` holds: the forge follows workspaces, a page doesn't. */
async function comes(page: Page, check: () => Promise<void>) {
	await expect(async () => {
		await page.reload();
		await check();
	}).toPass({ timeout: 10_000, intervals: [100, 200] });
}

/** The top of a review: its state, its title and who asks what. */
const top = (page: Page) => page.locator('main header').first();
const state = (page: Page) => top(page).getByRole('img');

/** Asks for the review of a workspace, from the page of the repository. */
async function askFor(page: Page, workspace: string) {
	await page.goto('/work');
	await page.getByRole('link', { name: /^Reviews/ }).click();
	await page.getByRole('link', { name: 'Ask for a review' }).click();
	await page.getByRole('link', { name: workspace, exact: true }).click();
}

test('a review is asked for, read, followed, and lands', async ({ browser }) => {
	const [bob, workspace] = [aName('bob'), aName('retry')];
	const page = await openPage(browser);
	await signUp(page, bob);
	const work = new Worker(bob);
	await work.commit(workspace, `${workspace}.md`, 'first text\n', 'Keep the parts already sent');
	await work.commit(workspace, `${workspace}-2.md`, 'second text\n', 'Retry with a growing delay');

	await askFor(page, workspace);
	// What is about to be asked is shown, and the title is the first change's.
	await expect(page.locator('#title')).toHaveValue('Keep the parts already sent');
	await expect(page.getByRole('link', { name: 'Retry with a growing delay' })).toBeVisible();
	await page.locator('#title').fill('Retry <b>uploads</b>');
	await page.locator('#message').fill('Because **links** break.\n\n<script>alert(1)</script>');
	await page.getByRole('button', { name: 'Ask for the review' }).click();

	await expect(page).toHaveURL(/\/work\/reviews\/\d+$/);
	await expect(page.getByRole('heading', { level: 2 }).first()).toContainText(
		'Retry <b>uploads</b>'
	);
	await expect(state(page)).toHaveAccessibleName('open');
	await expect(top(page)).toContainText(`${bob} asks to land 2 changes onto main`);
	await expect(page.locator('.message strong')).toHaveText('links');
	await expect(page.locator('.message script')).toHaveCount(0);
	await expect(page.getByText('first text')).toBeVisible();
	await expect(page.getByText('second text')).toBeVisible();

	// Anyone sees it, in the list too, and only its author closes it.
	const visitor = await openPage(browser);
	await visitor.goto('/work/reviews');
	await visitor.getByRole('link', { name: 'Retry <b>uploads</b>' }).first().click();
	await expect(state(visitor)).toHaveAccessibleName('open');
	await expect(visitor.getByRole('button', { name: 'Close without landing' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Close without landing' })).toBeVisible();

	await work.commit(workspace, `${workspace}-3.md`, 'third text\n', 'Say when it gives up');
	const menu = page.getByRole('button', { name: 'Version 2' });
	await comes(page, () => expect(menu).toBeVisible({ timeout: 200 }));
	await expect(page.getByText('third text')).toBeVisible();
	await menu.click();
	await page.getByRole('link', { name: 'Version 1' }).click();
	await expect(page.getByText('This is version 1.')).toBeVisible();
	await expect(page.getByText('third text')).toHaveCount(0);

	await work.land(workspace);
	await page.getByRole('link', { name: 'see version 2' }).click();
	await comes(page, () => expect(state(page)).toHaveAccessibleName('landed', { timeout: 200 }));
	// What it held is still there to read.
	await expect(page.getByText('third text')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Close without landing' })).toHaveCount(0);
	await page.goto('/work/reviews?state=landed');
	await expect(page.getByRole('link', { name: 'Retry <b>uploads</b>' }).first()).toBeVisible();
});

test('a review is closed, and what cannot be asked says why', async ({ browser }) => {
	const [bob, workspace] = [aName('bob'), aName('close')];
	const page = await openPage(browser);
	await page.goto('/work/reviews/new');
	await expect(page).toHaveURL(/\/~sign-in\?back=/);
	await signUp(page, bob);
	await page.goto('/work/reviews/new');
	await expect(page.getByRole('heading', { name: 'You have no workspace here' })).toBeVisible();

	const work = new Worker(bob);
	await work.commit(workspace, `${workspace}.md`, 'text\n', 'Write something');
	await askFor(page, workspace);
	await page.locator('#title').fill('   ');
	await page.locator('#message').fill('What I typed stays.');
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	await expect(page.locator('#title')).toHaveAttribute('aria-invalid', 'true');
	await expect(page.locator('#message')).toHaveValue('What I typed stays.');
	await page.locator('#title').fill('Something');
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	await expect(state(page)).toHaveAccessibleName('open');

	await askFor(page, workspace);
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	await expect(page.getByRole('alert')).toContainText('has an open review onto main already');

	await page.goto('/work/reviews');
	await page.getByRole('link', { name: 'Something' }).first().click();
	await page.getByRole('button', { name: 'Close without landing' }).click();
	await expect(state(page)).toHaveAccessibleName('closed');
	await expect(top(page)).toContainText(`Closed by ${bob}`);
});

test('a review whose workspace is deleted says so', async ({ browser }) => {
	const [bob, workspace] = [aName('bob'), aName('gone')];
	const page = await openPage(browser);
	await signUp(page, bob);
	const work = new Worker(bob);
	await work.commit(workspace, `${workspace}.md`, 'text\n', 'Write something');
	await askFor(page, workspace);
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	await work.delete(workspace);
	await comes(page, () => expect(state(page)).toHaveAccessibleName('closed', { timeout: 200 }));
	await expect(top(page)).toContainText('when its workspace was deleted');
	await expect(page.getByRole('link', { name: 'Write something' })).toBeVisible();
});

test('there is no page for a review that is not there', async ({ page }) => {
	for (const path of ['/work/reviews/99999', '/work/reviews/0', '/work/reviews/1/2']) {
		expect((await page.goto(path))?.status(), path).toBe(404);
	}
});
