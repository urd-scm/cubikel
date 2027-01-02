import { expect, test, type Page } from '@playwright/test';
import { expectInert, watch } from './helpers';
import { aName, anAddress, openPage, signUp } from './people';
import { letWrite, Worker } from './work';

/** A page that runs the forge's script, and is never loaded again: what it shows came by itself. */
async function reader(page: Page, path: string) {
	await page.goto(path);
	await page.evaluate(() => document.documentElement.setAttribute('data-stayed', 'yes'));
	return () => expect(page.locator('html')).toHaveAttribute('data-stayed', 'yes');
}

test('a page shows what changes while it is read', async ({ page, browser }) => {
	const bob = aName('bob');
	const workspace = aName('live');
	const his = await openPage(browser);
	await signUp(his, bob);
	letWrite(bob);
	const work = new Worker(bob);

	const seen = watch(page);
	const stayed = await reader(page, '/work/workspaces');
	const item = page.getByRole('listitem').filter({ hasText: workspace });
	await expect(item).toHaveCount(0);
	await work.commit(workspace, `${workspace}.md`, 'one\n', `Begin ${workspace}`);
	await expect(item).toHaveCount(1);
	await stayed();
	await expectInert(page, seen);

	// A review asked for, and a comment, from another browser.
	await his.goto(`/work/reviews/new?workspace=${encodeURIComponent(workspace)}`);
	await his.getByLabel('Title').fill(`Look at ${workspace}`);
	await his.getByRole('button', { name: 'Ask for the review' }).click();
	await expect(his).toHaveURL(/\/work\/reviews\/\d+$/);
	const stayedToo = await reader(page, new URL(his.url()).pathname);
	await his.getByText('Comment on the whole review').click();
	await his.getByLabel('Your comment').fill('It came by itself.');
	await his.getByRole('button', { name: 'Comment', exact: true }).last().click();
	await expect(page.getByText('It came by itself.')).toBeVisible();
	await stayedToo();
});

test('what is being written stays when the page changes', async ({ browser }) => {
	const bob = aName('bob');
	const workspace = aName('typed');
	const context = await browser.newContext({ extraHTTPHeaders: anAddress() });
	const page = await context.newPage();
	await signUp(page, bob);
	letWrite(bob);
	const work = new Worker(bob);
	await work.commit(workspace, `${workspace}.md`, 'one\n', 'One');
	await page.goto(`/work/reviews/new?workspace=${encodeURIComponent(workspace)}`);
	await page.getByLabel('Title').fill('Two changes');
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	await page.getByText('Comment on the whole review').click();
	const box = page.getByLabel('Your comment');
	await box.fill('Half a sent');
	await work.commit(workspace, `${workspace}.md`, 'two\n', `Then ${workspace}`);
	await expect(page.getByText(`Then ${workspace}`).first()).toBeVisible();
	await expect(box).toHaveValue('Half a sent');
	await expect(box).toBeFocused();
});

test('a stream is for who may read the repository', async ({ request }) => {
	const answer = await request.get('/nobody/nothing', {
		headers: { accept: 'text/event-stream' }
	});
	expect(answer.status()).toBe(204);
});
