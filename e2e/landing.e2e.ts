import { expect, test, type Page } from '@playwright/test';
import { aName, openPage, signUp } from './people';
import { letWrite, Worker } from './work';

/** Asks for the review of a workspace; answers its address. */
async function askFor(page: Page, workspace: string): Promise<string> {
	await page.goto(`/work/reviews/new?workspace=${workspace}`);
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	await expect(page).toHaveURL(/\/work\/reviews\/\d+$/);
	return page.url();
}

const box = (page: Page) => page.getByRole('region', { name: 'To land' });
const state = (page: Page) => page.locator('main header .state').first();

test('work is approved and lands from the page, without a script', async ({ browser }) => {
	const [alice, bob] = [aName('alice'), aName('bob')];
	const [workspace, ref] = [aName('land'), aName('guarded')];
	const [hers, his, visitor] = await Promise.all([1, 2, 3].map(() => openPage(browser)));
	await signUp(hers, alice);
	await signUp(his, bob);
	letWrite(alice);
	const work = new Worker(alice);
	await new Worker('root', 'admin').makeRef(ref, 1);
	await work.commit(workspace, `${workspace}-1.md`, 'one\n', 'Write the first part');
	await work.commit(
		workspace,
		`${workspace}-2.md`,
		'two\n',
		'Write the second part',
		'acme,large,2.1'
	);
	await work.setOnto(workspace, ref);
	const review = await askFor(hers, workspace);

	// A visitor reads what is needed, and has nothing to press.
	await visitor.goto(review);
	await expect(box(visitor)).toContainText('0 of 2 changes have their approvals');
	await expect(box(visitor).getByRole('button')).toHaveCount(0);

	await box(hers)
		.getByRole('button', { name: `Land on ${ref}` })
		.click();
	await expect(box(hers).getByRole('alert')).toContainText('2 changes lack approvals');
	await expect(state(hers)).toHaveText('Open');

	// Bob has an account, and no right in the repository; then he has.
	await his.goto(review);
	await expect(box(his).getByRole('button', { name: /^Land/ })).toHaveCount(0);
	await box(his).getByRole('button', { name: 'Approve' }).click();
	await expect(box(his).getByRole('alert')).toContainText("doesn't let you do this");
	letWrite(bob);

	// The first change alone, then the other.
	await his.goto(review);
	await box(his).getByLabel('Write the second part').uncheck();
	await box(his).getByRole('button', { name: 'Approve' }).click();
	await expect(box(his)).toContainText('1 of 2 changes has its approvals');
	await expect(box(his).getByRole('link', { name: bob, exact: true })).toHaveCount(1);
	await box(his)
		.getByRole('button', { name: /^Take back my approval/ })
		.click();
	await expect(box(his)).toContainText('0 of 2 changes');
	await box(his).getByRole('button', { name: 'Approve' }).click();
	await expect(box(his)).toContainText('Every change has its approvals');
	await expect(box(his).getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);

	await hers.goto(review);
	await expect(state(hers)).toHaveText('Ready to land');
	await box(hers).getByRole('button', { name: /^Land/ }).click();
	await expect(hers).toHaveURL(review);
	await expect(state(hers)).toHaveText('Landed');
	await expect(box(hers)).toHaveCount(0);
});

test('what changed since it was read does not land, and says so', async ({ browser }) => {
	const [alice, workspace] = [aName('alice'), aName('moved')];
	const page = await openPage(browser);
	await signUp(page, alice);
	letWrite(alice);
	const work = new Worker(alice);
	await work.commit(workspace, `${workspace}.md`, 'one\n', 'Write it');
	const review = await askFor(page, workspace);
	await expect(box(page)).toContainText('main asks for no approval and no check');
	await work.commit(workspace, `${workspace}-2.md`, 'two\n', 'Write more', 'acme,large,2.1');
	await box(page).getByRole('button', { name: /^Land/ }).click();
	await expect(page.getByRole('alert')).toContainText('changed since you opened this page');
	await expect(state(page)).toHaveText('Open');

	// An older version is read, and neither approved nor landed.
	await expect(async () => {
		await page.goto(`${review}?version=1`);
		await expect(page.getByText('This is version 1.')).toBeVisible({ timeout: 200 });
	}).toPass({ timeout: 10_000 });
	await expect(box(page)).toHaveCount(0);

	await page.goto(review);
	await page.setViewportSize({ width: 360, height: 800 });
	const wide = () => page.locator('html').evaluate((html) => html.scrollWidth - html.clientWidth);
	expect(await wide()).toBe(0);
	await box(page).getByRole('button', { name: 'Land on main' }).click();
	await expect(state(page)).toHaveText('Landed');

	// What an agent made and landed counts for it, beside its author.
	await page.goto('/work/contributors');
	const agents = page.getByRole('region', { name: /^Agents/ });
	await expect(agents.getByRole('listitem').filter({ hasText: 'Acme Large 2.1' })).toBeVisible();
	const people = page.getByRole('region', { name: /^People/ });
	await expect(people.getByRole('listitem').filter({ hasText: 'Bob Worker' })).toBeVisible();
});
