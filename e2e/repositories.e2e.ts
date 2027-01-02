import { expect, test, type Page } from '@playwright/test';
import { aName, openPage, signUp } from './people';
import { Worker } from './work';

/** Fills the form of a new repository, as its person, and sends it. */
async function make(page: Page, name: string, reads: 'Public' | 'Private', about = '') {
	await page.goto('/~new-repository');
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Description').fill(about);
	await expect(page.getByRole('radio', { name: 'Public' })).toBeChecked();
	await page.getByRole('radio', { name: reads }).check();
	await page.getByRole('button', { name: 'Make the repository' }).click();
}

/** The menu of the top bar that makes a repository or an organization. */
const makeMenu = (page: Page) =>
	page.getByRole('banner').getByRole('button', { name: /^Make something/ });

const status = async (page: Page, path: string) =>
	(await page.request.get(path, { maxRedirects: 0 })).status();

test('a repository is made, and says how to publish to it', async ({ browser }) => {
	const [page, visitor] = [await openPage(browser), await openPage(browser)];
	const alice = aName('alice');
	expect((await visitor.goto('/~new-repository'))?.url()).toContain('/~sign-in');
	await expect(makeMenu(visitor)).toHaveCount(0);
	await signUp(page, alice);
	await makeMenu(page).click();
	for (const w of [1280, 360]) {
		await page.setViewportSize({ width: w, height: 420 });
		await page.goto('/');
		await makeMenu(page).click();
		await page.screenshot({ path: `/tmp/claude-1000/s/102938350750/scratchpad/nb${w}.png` });
	await page.getByRole('link', { name: 'Repository', exact: true }).click();
	await expect(page).toHaveURL('/~new-repository');
	await make(page, 'Not A Name', 'Public', 'kept');
	await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
	await expect(page.getByLabel('Description')).toHaveValue('kept');
	await make(page, 'tools', 'Public', '<b>Tools</b> & more');
	await expect(page).toHaveURL(`/${alice}/tools`);
	// What was deleted is found from one's own profile.
	await page.goto(`/${alice}`);
	await account(page).click();
	await page.screenshot({ path: '/tmp/claude-1000/s/102938350750/scratchpad/nbp.png' });
	await page.getByRole('main').getByRole('link', { name: 'Trash' }).click();
	await expect(page).toHaveURL('/~trash');
	await page.goto(`/${alice}/tools`);
	await expect(page.getByText('<b>Tools</b> & more')).toBeVisible();
	await expect(page.getByText(`/${alice}/tools\nurd login origin --user ${alice}`)).toBeVisible();
	await make(page, 'tools', 'Public');
	await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');

	await visitor.goto(`/${alice}`);
	await visitor.getByRole('link', { name: 'tools', exact: true }).click();
	await expect(visitor.getByText('No history yet')).toBeVisible();
	await expect(visitor.getByText('urd publish')).toHaveCount(0);
	await expect(visitor.getByRole('link', { name: 'Settings' })).toHaveCount(0);
	expect(await status(visitor, `/${alice}/tools/settings`)).toBe(303);
});

test('a private repository is there for its owner alone, on every page', async ({ browser }) => {
	const [hers, his, visitor] = [
		await openPage(browser),
		await openPage(browser),
		await openPage(browser)
	];
	const [alice, bob] = [aName('alice'), aName('bob')];
	await signUp(hers, alice);
	await signUp(his, bob);
	await make(hers, 'secret', 'Private', 'Not for bob');
	await expect(hers.getByText('Private', { exact: true })).toBeVisible();
	const repo = `/${alice}/secret`;
	const work = new Worker(alice, 'admin', repo.slice(1));
	await work.begin('plan.md', '# The secret plan\n');
	await work.commit('next', 'plan.md', '# Another plan\n', 'Plan again');
	await hers.goto(`${repo}/reviews/new?workspace=next`);
	await hers.getByRole('button', { name: 'Ask for the review' }).click();
	await expect(hers).toHaveURL(`${repo}/reviews/1`);

	const pages = [
		'',
		'/tree/main',
		'/blob/main/plan.md',
		'/raw/main/plan.md',
		'/log/main',
		'/changeset/main',
		'/refs',
		'/tags',
		'/workspaces',
		'/workspaces/next',
		'/contributors',
		'/reviews',
		'/reviews/1',
		'/reviews/new',
		'/go?rev=main'
	];
	// The words for one that isn't there, whatever its page.
	const nothing = await (await visitor.request.get(`/${alice}/nothing`)).text();
	for (const path of pages) {
		expect(await status(hers, repo + path), `hers ${path}`).toBeLessThan(400);
		for (const page of [his, visitor]) {
			const answer = await page.request.get(repo + path, { maxRedirects: 0 });
			expect(answer.status(), path).toBe(404);
			expect(await answer.text()).not.toMatch(/Not for bob|secret plan|Another plan/);
		}
	}
	const there = await (await visitor.request.get(repo)).text();
	expect(there.replaceAll('secret', 'nothing')).toBe(nothing);
	expect(await status(his, `${repo}/settings`)).toBe(404);
	for (const page of [his, visitor]) {
		await page.goto(`/${alice}`);
		await expect(page.getByRole('link', { name: 'secret' })).toHaveCount(0);
	}
	const raw = await hers.request.get(`${repo}/raw/main/plan.md`);
	expect(raw.headers()['cache-control']).toBe('private, no-cache');

	// Made public, everyone reads it, and only its owner changes it.
	await hers.goto(`${repo}/settings`);
	await hers.getByRole('radio', { name: 'Public' }).check();
	await hers.getByRole('button', { name: 'Save' }).click();
	await expect(hers.getByRole('status')).toHaveText('Saved.');
	for (const path of pages.filter((path) => path !== '/reviews/new')) {
		expect(await status(visitor, repo + path), path).toBeLessThan(400);
	}
	expect(await status(his, `${repo}/settings`)).toBe(404);
});

test('a repository is renamed, and its old address leads to it', async ({ browser }) => {
	const [page, visitor] = [await openPage(browser), await openPage(browser)];
	const alice = aName('alice');
	await signUp(page, alice);
	await make(page, 'before', 'Public');
	await new Worker(alice, 'admin', `${alice}/before`).begin('a b.md', 'text\n');
	await page.goto(`/${alice}/before`);
	await page.getByRole('link', { name: 'Settings' }).click();
	await page.getByLabel('Name').fill('Af ter');
	await page.getByRole('button', { name: 'Rename' }).click();
	await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
	await page.getByLabel('Name').fill('after');
	await page.getByRole('button', { name: 'Rename' }).click();
	await expect(page).toHaveURL(`/${alice}/after/settings?done=renamed`);
	await visitor.goto(`/${alice}/before/blob/main/a%20b.md?view=code`);
	await expect(visitor).toHaveURL(`/${alice}/after/blob/main/a%20b.md?view=code`);
	await expect(visitor.getByText('text', { exact: true })).toBeVisible();
});

test('a repository goes to the trash, comes back, and is deleted for good', async ({ browser }) => {
	const [page, visitor] = [await openPage(browser), await openPage(browser)];
	const alice = aName('alice');
	const repo = `/${alice}/old`;
	await signUp(page, alice);
	await make(page, 'old', 'Public');
	const remove = async () => {
		await page.goto(`${repo}/settings`);
		await page.getByRole('button', { name: 'in the trash' }).click();
		await expect(page).toHaveURL('/~trash');
		await expect(page.getByRole('heading', { name: repo.slice(1) })).toBeVisible();
	};
	await remove();
	for (const who of [page, visitor]) expect(await status(who, repo)).toBe(404);
	await page.getByRole('button', { name: 'Take it back' }).click();
	await expect(page).toHaveURL(repo);
	expect(await status(visitor, repo)).toBe(200);

	await remove();
	await page.getByText('Delete for good', { exact: true }).click();
	await page.getByLabel(/^Type /).fill('old');
	await page.getByRole('button', { name: 'for good' }).click();
	await expect(page.getByLabel(/^Type /)).toHaveAttribute('aria-invalid', 'true');
	await page.getByLabel(/^Type /).fill(repo.slice(1));
	await page.getByRole('button', { name: 'for good' }).click();
	await expect(page.getByRole('status')).toContainText('deleted for good');
	await expect(page.getByText('Nothing in the trash')).toBeVisible();
	expect(await status(page, repo)).toBe(404);
});

test('an owner of an organization makes its repositories, and its members read them', async ({
	browser
}) => {
	const [hers, his] = [await openPage(browser), await openPage(browser)];
	const [alice, bob, acme] = [aName('alice'), aName('bob'), aName('acme')];
	await signUp(hers, alice);
	await signUp(his, bob);
	await hers.goto('/~new-organization');
	await hers.locator('#name').fill(acme);
	await hers.getByRole('button', { name: 'Make the organization' }).click();
	await hers.goto(`/${acme}`);
	await hers.getByRole('main').getByRole('link', { name: 'New repository' }).click();
	await expect(hers.getByRole('combobox', { name: 'Owner' })).toHaveValue(acme);
	await hers.getByLabel('Name').fill('plans');
	await hers.getByRole('radio', { name: 'Private' }).check();
	await hers.getByRole('button', { name: 'Make the repository' }).click();
	await expect(hers).toHaveURL(`/${acme}/plans`);
	expect(await status(his, `/${acme}/plans`)).toBe(404);

	await hers.goto(`/~organization/${acme}`);
	await hers.getByLabel('Add someone by their name').fill(bob);
	await hers.getByRole('button', { name: 'Add as a member' }).click();
	expect(await status(his, `/${acme}/plans`)).toBe(200);
	expect(await status(his, `/${acme}/plans/settings`)).toBe(404);
	await his.goto(`/${acme}`);
	await expect(his.getByRole('link', { name: 'plans' })).toBeVisible();
	await expect(his.getByRole('main').getByRole('link', { name: 'New repository' })).toHaveCount(0);
	await makeMenu(his).click();
	await expect(his.getByRole('link', { name: 'Repository', exact: true })).toHaveAttribute(
		'href',
		'/~new-repository'
	);
});
