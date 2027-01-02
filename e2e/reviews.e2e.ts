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
const state = (page: Page) => top(page).locator('.state');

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
	await expect(state(page)).toHaveText('Open');
	await expect(top(page)).toContainText(`${bob} asks to land 2 changes onto main`);
	await expect(page.locator('.message strong')).toHaveText('links');
	await expect(page.locator('.message script')).toHaveCount(0);
	await expect(page.getByText('first text')).toBeVisible();
	await expect(page.getByText('second text')).toBeVisible();

	// Anyone sees it, in the list too, and only its author closes it.
	const visitor = await openPage(browser);
	await visitor.goto('/work/reviews');
	await visitor.getByRole('link', { name: 'Retry <b>uploads</b>' }).first().click();
	await expect(state(visitor)).toHaveText('Open');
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
	await comes(page, () => expect(state(page)).toHaveText('Landed', { timeout: 200 }));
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
	await page.locator('#title').fill(`About ${workspace}`);
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	await expect(state(page)).toHaveText('Open');

	await askFor(page, workspace);
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	await expect(page.getByRole('alert')).toContainText('has an open review onto main already');

	await page.goto('/work/reviews');
	await page.getByRole('link', { name: `About ${workspace}` }).click();
	await page.getByRole('button', { name: 'Close without landing' }).click();
	await expect(state(page)).toHaveText('Closed');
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
	await comes(page, () => expect(state(page)).toHaveText('Closed', { timeout: 200 }));
	await expect(top(page)).toContainText('when its workspace was deleted');
	await expect(page.getByRole('link', { name: 'Write something' })).toBeVisible();
});

test('there is no page for a review that is not there', async ({ page }) => {
	for (const path of ['/work/reviews/99999', '/work/reviews/0', '/work/reviews/1/2']) {
		expect((await page.goto(path))?.status(), path).toBe(404);
	}
});

test('lines are commented, answered, resolved, and keep their text', async ({ browser }) => {
	const [bob, carol, workspace] = [aName('bob'), aName('carol'), aName('talk')];
	const page = await openPage(browser);
	await signUp(page, bob);
	const work = new Worker(bob);
	const [file, other] = [`${workspace}.md`, `${workspace}-2.md`];
	await work.commit(workspace, file, 'one\ntwo\nthree\n', 'Write three lines');
	await work.commit(workspace, other, 'kept\n', 'Write one more');
	await askFor(page, workspace);
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	const review = page.url();

	// Who isn't signed in reads, and is asked to sign in.
	const visitor = await openPage(browser);
	await visitor.goto(review);
	await expect(visitor.getByRole('link', { name: 'Sign in' }).last()).toBeVisible();
	await expect(visitor.locator('.hunks .n a')).toHaveCount(0);

	const reader = await openPage(browser);
	await signUp(reader, carol);
	await reader.goto(review);
	const of = (p: Page, name: string) => p.locator('section.file', { hasText: name });
	await of(reader, file).getByRole('link', { name: '2', exact: true }).click();
	await expect(reader.getByLabel('Comment on line 2')).toBeVisible();
	// Refused, the form stays under its line with what was typed.
	await reader.getByLabel('Comment on line 2').fill('   ');
	await reader.getByRole('button', { name: 'Comment', exact: true }).last().click();
	await expect(reader.getByText('Write something first.')).toBeVisible();
	await reader
		.getByLabel('Comment on line 2')
		.fill('Why **two**?\n\n# comment.1\n\n<script>alert(1)</script>');
	await reader.getByRole('button', { name: 'Comment', exact: true }).last().click();
	await expect(reader).toHaveURL(/#comment\.1$/);
	const row = of(reader, file).locator('tr', { hasText: 'two' }).first();
	const under = row.locator('xpath=following-sibling::tr[1]');
	await expect(under.locator('strong')).toHaveText('two');
	await expect(under.locator('script')).toHaveCount(0);
	await expect(reader.locator('[id="comment.1"]')).toHaveCount(1);

	// One on a file that won't change, and one on the review as a whole.
	await of(reader, other).getByRole('link', { name: '1', exact: true }).click();
	await reader.getByLabel('Comment on line 1').fill('This one stays');
	await reader.getByRole('button', { name: 'Comment', exact: true }).last().click();
	await reader.getByText('Comment on the whole review').click();
	await reader.getByLabel('Your comment').fill('Good work');
	await reader.getByRole('button', { name: 'Comment', exact: true }).first().click();
	const discussion = page.getByRole('region', { name: 'Discussion' });
	await page.goto(review);
	await expect(discussion).toContainText('2 open threads on the lines below');
	await expect(discussion.getByText('Good work')).toBeVisible();

	// Its author answers, and changes the line.
	const first = page.getByRole('region', { name: 'Thread 1', exact: true });
	await first.getByText('Answer', { exact: true }).click();
	await first.getByLabel('Your answer').fill('It goes away.');
	await first.getByRole('button', { name: 'Send the answer' }).click();
	await expect(page).toHaveURL(/#comment\.4$/);
	await expect(first.getByText('It goes away.')).toBeVisible();
	await work.commit(workspace, file, 'one\nthree\n', 'Two lines are enough');
	// The page stays on the version that was answered, and says there is another.
	const newer = page.getByRole('link', { name: 'see version 2' });
	await comes(page, () => expect(newer).toBeVisible({ timeout: 200 }));
	await newer.click();
	// The thread left the line, now another, and says where it was. The other file's stays.
	await expect(discussion.getByText('It goes away.')).toBeVisible();
	await expect(discussion.locator('pre', { hasText: 'two' })).toBeVisible();
	await expect(of(page, other).getByText('This one stays')).toBeVisible();
	await expect(of(page, file).getByRole('region')).toHaveCount(0);
	await discussion.getByRole('link', { name: `${file}, line 2, on version 1` }).click();
	await expect(page.getByText('This is version 1.')).toBeVisible();
	await expect(of(page, file).getByText('It goes away.')).toBeVisible();

	// Resolved, it folds, on the version it was resolved from; and it can be opened again.
	await first.getByRole('button', { name: 'Resolve' }).click();
	await expect(page.getByText('This is version 1.')).toBeVisible();
	await expect(first.getByText(`Resolved by ${bob}`)).toBeVisible();
	await page.goto(review);
	await expect(discussion).toContainText('1 open thread on the lines below');
	await first.getByText(`Resolved by ${bob}`).click();
	await first.getByRole('button', { name: 'Open again' }).click();
	await expect(first.getByRole('button', { name: 'Resolve' })).toBeVisible();
	await page.goto('/work/reviews');
	await expect(page.locator('li', { hasText: bob }).first()).toContainText('3 open threads');

	// Only who started it, the author and admins resolve; anyone signed in answers.
	const stranger = await openPage(browser);
	await signUp(stranger, aName('dave'));
	await stranger.goto(review);
	await expect(stranger.getByText('Answer', { exact: true }).first()).toBeVisible();
	await expect(stranger.getByRole('button', { name: 'Resolve' })).toHaveCount(0);
});

test('either number of an unchanged line opens the form under it', async ({ browser }) => {
	const [bob, workspace] = [aName('bob'), aName('numbers')];
	const page = await openPage(browser);
	await signUp(page, bob);
	const work = new Worker(bob);
	await work.commit(workspace, 'README.md', '# Work\n\nThe same history.\n', 'Say it shorter');
	await askFor(page, workspace);
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	const numbers = page.locator('tr.u').first().locator('.n a');
	await expect(numbers).toHaveCount(2);
	for (const at of [0, 1]) {
		await numbers.nth(at).click();
		await expect(page.getByLabel(/^\s*Comment on line \d+/)).toBeVisible();
		await page.getByRole('link', { name: 'Cancel' }).click();
	}
});
