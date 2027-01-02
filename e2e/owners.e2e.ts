import { expect, test, type Page } from '@playwright/test';
import { expectInert, watch } from './helpers';
import { account, ADMIN, aName, openPage, signUp } from './people';

async function makeOrganization(page: Page, name: string, displayName = '') {
	await page.goto('/~new-organization');
	await page.locator('#name').fill(name);
	await page.getByLabel('Display name').fill(displayName);
	await page.getByRole('button', { name: 'Make the organization' }).click();
}

async function own(admin: Page, repository: string, owner: string) {
	await admin.goto('/~admin/repositories');
	const row = admin.locator('main li').filter({ has: admin.locator(`a[href="/${repository}"]`) });
	await row.getByLabel('Owner').fill(owner);
	await row.getByRole('button', { name: 'Save' }).click();
	return row;
}

test('a person has a profile anyone reads', async ({ browser }) => {
	const page = await openPage(browser);
	const visitor = await openPage(browser);
	const name = aName('pat');
	await signUp(page, name);
	await account(page).click();
	await page.getByRole('link', { name: 'Profile' }).click();
	await expect(page).toHaveURL(`/${name}`);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
	await page.getByRole('link', { name: 'Edit your profile' }).click();
	const hostile = '<img src=x onerror=alert(1)> writes tests';
	await page.getByLabel('Display name').fill('Pat Doe');
	await page.getByLabel('About you').fill(hostile);
	await page.getByRole('button', { name: 'Save the profile' }).click();
	await expect(page.getByLabel('About you')).toHaveValue(hostile);

	await visitor.goto(`/${name}`);
	await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Pat Doe');
	await expect(visitor.locator('main')).toContainText(hostile);
	await expect(visitor.getByRole('link', { name: 'Edit your profile' })).toHaveCount(0);
	expect((await visitor.goto('/nobody-has-this-name'))?.status()).toBe(404);
});

test('an organization is made, and its members changed', async ({ browser }) => {
	const page = await openPage(browser);
	const other = await openPage(browser);
	const visitor = await openPage(browser);
	const [name, friend, organization] = [aName('olga'), aName('finn'), aName('acme')];
	await signUp(page, name);
	await signUp(other, friend);
	await makeOrganization(page, organization, 'Acme & Co');
	await expect(page).toHaveURL(`/~organization/${organization}`);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Acme & Co');

	const add = page.getByLabel('Add someone by their name');
	await add.fill('nobody-has-this-name');
	await page.getByRole('button', { name: 'Add as a member' }).click();
	await expect(add).toHaveAttribute('aria-invalid', 'true');
	await add.fill(friend);
	await page.getByRole('button', { name: 'Add as a member' }).click();
	await expect(page.getByRole('status')).toHaveText(`${friend} is a member now.`);

	// A member isn't an owner.
	expect((await other.goto(`/~organization/${organization}`))?.status()).toBe(403);
	const answer = await other.request.post(`/~organization/${organization}?/member`, {
		headers: { origin: new URL(other.url()).origin, accept: 'text/html' },
		form: { name: friend, to: 'owner' }
	});
	expect(await answer.text()).toContain('Only an owner');

	const row = (who: string) => page.locator('main li', { hasText: who });
	// The only owner can't stop being one.
	await expect(row(name)).toContainText('Owner');
	await expect(row(name).getByRole('button', { name: /^Change/ })).toHaveCount(0);
	await row(friend)
		.getByRole('button', { name: /^Change/ })
		.click();
	await row(friend).getByRole('button', { name: 'Make an owner' }).click();
	await expect(row(friend)).toContainText('Owner');
	await row(name)
		.getByRole('button', { name: /^Change/ })
		.click();
	await row(name).getByRole('button', { name: 'Leave the organization' }).click();
	await expect(page).toHaveURL(`/${organization}`);

	await visitor.goto(`/${organization}`);
	await expect(visitor.locator('main')).toContainText(friend);
	await expect(visitor.locator('main')).not.toContainText(name);
	await visitor.goto(`/${friend}`);
	await expect(visitor.getByRole('link', { name: organization })).toBeVisible();
	expect((await visitor.goto(`/~organization/${organization}`))?.url()).toContain('/~sign-in');
});

test('a name a repository, a person or the forge has is not given', async ({ browser }) => {
	const page = await openPage(browser);
	await signUp(page, aName('names'));
	for (const name of ['fixture', 'team', ADMIN, 'kept', 'urd']) {
		await makeOrganization(page, name);
		await expect(page.locator('#name-about'), name).toContainText('is taken');
	}
	const visitor = await openPage(browser);
	await visitor.goto('/~sign-up');
	await visitor.getByLabel('Name').fill('fixture');
	await visitor.getByLabel('Email').fill('fixture@example.com');
	await visitor.getByLabel('Password').fill('a long password');
	await visitor.getByRole('button', { name: 'Make the account' }).click();
	await expect(visitor.locator('#name-about')).toContainText('is taken');
});

test('an admin gives a repository to an organization', async ({ browser }) => {
	const admin = await openPage(browser, true);
	const visitor = await openPage(browser);
	const organization = aName('studio');
	await makeOrganization(admin, organization);
	const wrong = await own(admin, 'regions', 'nobody-has-this-name');
	await expect(wrong.getByLabel('Owner')).toHaveAttribute('aria-invalid', 'true');
	const row = await own(admin, 'regions', organization);
	await expect(row.getByRole('status')).toHaveText('Saved.');

	await visitor.goto('/');
	const listed = visitor.locator('main li', { hasText: 'regions' });
	await expect(listed.getByRole('link', { name: organization })).toBeVisible();
	await visitor.goto('/regions/refs');
	await visitor.getByRole('main').getByRole('link', { name: organization }).click();
	await expect(visitor.getByRole('link', { name: 'regions' })).toBeVisible();

	await admin.goto('/~admin/organizations');
	await expect(admin.locator('main li', { hasText: organization })).toContainText('1 repository');
	await admin.goto('/~admin/log');
	await expect(
		admin.locator('main li', { hasText: `regions given to ${organization}` })
	).toBeVisible();
	await own(admin, 'regions', '');
	await visitor.goto('/regions');
	await expect(visitor.getByRole('main').getByRole('link', { name: organization })).toHaveCount(0);
});

test('pages about owners hold nothing that runs, and fit a phone', async ({ page, browser }) => {
	const seen = watch(page);
	const admin = await openPage(browser, true);
	const organization = `${aName('long')}-${'x'.repeat(20)}`;
	await makeOrganization(admin, organization, 'An organization whose name takes room');
	await page.context().addCookies(await admin.context().cookies());
	await page.setViewportSize({ width: 360, height: 700 });
	for (const path of [
		`/${ADMIN}`,
		`/${organization}`,
		`/~organization/${organization}`,
		'/~new-organization',
		'/~admin/organizations',
		'/~admin/repositories'
	]) {
		expect((await page.goto(path))?.status(), path).toBe(200);
		await expectInert(page, seen);
		const width = await page.evaluate(() => document.documentElement.scrollWidth);
		expect(width, path).toBeLessThanOrEqual(360);
	}
});
