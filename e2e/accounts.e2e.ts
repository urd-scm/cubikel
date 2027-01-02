import { expect, test } from '@playwright/test';
import { expectInert, watch } from './helpers';
import { ADMIN, account, aName, openPage, PASSWORD, signIn, signUp } from './people';

test('someone makes an account, signs out, and signs in where they were', async ({ browser }) => {
	const page = await openPage(browser);
	const name = aName('bob');
	await signUp(page, name);
	await account(page).click();
	await expect(page.getByRole('link', { name: 'Admin settings' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(account(page)).toHaveCount(0);

	await page.goto('/fixture/tree/main');
	const before = page.url();
	await page.getByRole('link', { name: 'Sign in' }).click();
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Password').fill('not the password');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('alert')).toContainText("don't go together");
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(before);
	await expect(account(page)).toContainText(name);
});

test('what is wrong with a new account is said at its field', async ({ browser }) => {
	const page = await openPage(browser);
	for (const [name, message] of [
		['Bob!', 'lowercase letters'],
		[ADMIN, 'is taken'],
		['kept', 'is taken']
	]) {
		await page.goto('/~sign-up');
		await page.getByLabel('Name').fill(name);
		await page.getByLabel('Email').fill('someone@example.com');
		await page.getByLabel('Password').fill(PASSWORD);
		await page.getByRole('button', { name: 'Make the account' }).click();
		await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
		await expect(page.locator('#name-about')).toContainText(message);
		await expect(page.getByLabel('Name')).toHaveValue(name);
	}
});

test('an account needs an address of its own, which its profile does not show', async ({
	browser
}) => {
	const page = await openPage(browser);
	const name = aName('mail');
	await page.goto('/~sign-up');
	await expect(page.getByLabel('Email')).toHaveAttribute('required');
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Email').fill(`${ADMIN.toUpperCase()}@example.com`);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Make the account' }).click();
	await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
	await expect(page.locator('#email-about')).toContainText('has this address already');
	await expect(page.getByLabel('Name')).toHaveValue(name);
	await signUp(page, name);

	await page.goto('/~account');
	// A person is shown with their name until they choose another.
	await expect(page.getByLabel('Display name')).toHaveValue(name);
	await expect(page.getByLabel('Email')).toHaveValue(`${name}@example.com`);
	await page.getByLabel('Email').fill(`new-${name}@example.com`);
	await page.getByLabel('Your password').fill('not the password');
	await page.getByRole('button', { name: 'Save the address' }).click();
	await expect(page.getByLabel('Your password')).toHaveAttribute('aria-invalid', 'true');
	await page.getByLabel('Your password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Save the address' }).click();
	await expect(page.getByRole('status')).toHaveText('Saved.');
	await page.goto('/~account');
	await expect(page.getByLabel('Email')).toHaveValue(`new-${name}@example.com`);

	const visitor = await openPage(browser);
	for (const who of [page, visitor]) {
		const answer = await who.goto(`/${name}`);
		expect(await answer?.text()).not.toContain('@example.com');
	}
});

test('the session is in a cookie no script reads, and in no page', async ({ browser }) => {
	const page = await openPage(browser);
	await signUp(page, aName('cookie'));
	const cookie = (await page.context().cookies()).find((c) => c.name === 'session');
	expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
	for (const path of ['/', '/~account', '/fixture']) {
		const answer = await page.goto(path);
		expect(await answer?.text()).not.toContain(cookie?.value);
		expect(answer?.headers()['cache-control']).toBe('private, no-cache');
	}
});

test('a form sent from another site is refused', async ({ browser }) => {
	const page = await openPage(browser);
	const name = aName('csrf');
	await signUp(page, name);
	for (const path of [
		'/~sign-in?/out',
		'/~account?/name',
		'/~admin/settings?/open',
		'/~sign-in?/in'
	]) {
		const answer = await page.request.post(path, {
			headers: { origin: 'https://evil.example' },
			form: { 'display-name': 'Changed', to: 'admins' }
		});
		expect(answer.status(), path).toBe(403);
	}
	await page.goto('/~account');
	await expect(page.getByLabel('Display name')).toHaveValue(name);
});

test('signing in leads back to this site only', async ({ browser }) => {
	const page = await openPage(browser);
	const name = aName('back');
	await signUp(page, name);
	await page.context().clearCookies();
	await page.goto('/~sign-in?back=%2F%2Fevil.example%2F');
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL('/');
});

test('pages about accounts are for who may see them', async ({ browser }) => {
	const page = await openPage(browser);
	await page.goto('/~account');
	await expect(page).toHaveURL('/~sign-in?back=%2F~account');
	await page.goto('/~admin/people');
	await expect(page).toHaveURL('/~sign-in?back=%2F~admin%2Fpeople');
	await signUp(page, aName('member'));
	for (const path of ['', '/people', '/settings', '/log']) {
		expect((await page.goto(`/~admin${path}`))?.status(), path).toBe(403);
	}
	// Its actions too, whatever the page shows.
	const answer = await page.request.post('/~admin/people?/admin', {
		headers: { origin: new URL(page.url()).origin, accept: 'text/html' },
		form: { name: ADMIN, to: 'no' }
	});
	expect(await answer.text()).toContain('Only an admin');
	const admin = await openPage(browser, true);
	expect((await admin.goto('/~admin/people'))?.status()).toBe(200);
});

test('a person changes their name and password, and signs out elsewhere', async ({ browser }) => {
	const page = await openPage(browser);
	const elsewhere = await openPage(browser);
	const name = aName('carol');
	await signUp(page, name);
	await signIn(elsewhere, name);
	await page.goto('/~account');
	const hostile = '<b onclick=alert(1)>Zoé</b>';
	await page.getByLabel('Display name').fill(hostile);
	await page.getByRole('button', { name: 'Save the profile' }).click();
	await expect(page.getByRole('status')).toHaveText('Saved.');
	await expect(page.getByLabel('Display name')).toHaveValue(hostile);

	await expect(page.locator('ul.list > li')).toHaveCount(2);
	await expect(page.locator('ul.list')).toContainText('Chrome on');
	await page.getByRole('button', { name: 'Sign out there' }).click();
	await expect(page.locator('ul.list > li')).toHaveCount(1);
	await elsewhere.goto('/');
	await expect(account(elsewhere)).toHaveCount(0);

	await signIn(elsewhere, name);
	await expect(account(elsewhere)).toBeVisible();
	await page.getByLabel('Current password').fill('not the password');
	await page.getByLabel('New password').fill('another password');
	await page.getByRole('button', { name: 'Change the password' }).click();
	await expect(page.getByLabel('Current password')).toHaveAttribute('aria-invalid', 'true');
	await page.getByLabel('Current password').fill(PASSWORD);
	await page.getByLabel('New password').fill('another password');
	await page.getByRole('button', { name: 'Change the password' }).click();
	await expect(page.getByRole('status')).toContainText('Changed');
	await elsewhere.goto('/');
	await expect(account(elsewhere)).toHaveCount(0);
	await signIn(elsewhere, name, 'another password');
	await expect(account(elsewhere)).toBeVisible();
});

test('an admin makes an account, whose person chooses the password with a link', async ({
	browser
}) => {
	const admin = await openPage(browser, true);
	const person = await openPage(browser);
	const name = aName('dan');
	await admin.goto('/~admin/people');
	await admin.getByLabel('Name').fill(name);
	await admin.getByLabel('Email').fill(`${name}@example.com`);
	await admin.getByRole('button', { name: 'Make the account' }).click();
	const link = await admin.getByLabel(`Give ${name} this link`).inputValue();
	expect(link).toMatch(/\/~link\/[\w-]{43}$/);
	const row = admin.locator('li', { hasText: name });
	await expect(row).toContainText('Has not chosen a password yet');

	expect((await person.goto(link))?.headers()['cache-control']).toBe('no-store');
	await expect(person.locator('main')).toContainText(name);
	await person.getByLabel('Password').fill(PASSWORD);
	await person.getByRole('button', { name: 'Choose this password' }).click();
	await expect(account(person)).toContainText(name);
	expect((await person.goto(link))?.status()).toBe(404);

	// Disabled, they are signed out at once.
	await admin.goto('/~admin/people');
	await row.getByRole('button', { name: /^Change/ }).click();
	await row.getByRole('button', { name: 'Disable the account' }).click();
	await expect(admin.getByRole('status')).toContainText('is disabled');
	await person.goto('/');
	await expect(account(person)).toHaveCount(0);
	await signIn(person, name);
	await expect(person.getByRole('alert')).toContainText('disabled');
	await row.getByRole('button', { name: /^Change/ }).click();
	await row.getByRole('button', { name: 'Enable the account' }).click();
	await signIn(person, name);
	await expect(account(person)).toBeVisible();

	await row.getByRole('button', { name: /^Change/ }).click();
	await row.getByRole('button', { name: 'Make an admin' }).click();
	await person.goto('/~admin/people');
	await expect(person.getByRole('heading', { level: 1 })).toHaveText('People');
	await row.getByRole('button', { name: /^Change/ }).click();
	await row.getByRole('button', { name: 'Remove from the admins' }).click();
	expect((await person.goto('/~admin/people'))?.status()).toBe(403);
});

test('a link that was never made leads nowhere', async ({ browser }) => {
	const page = await openPage(browser);
	expect((await page.goto('/~link/nonsense'))?.status()).toBe(404);
	await expect(page.locator('main')).toContainText("This link doesn't work.");
});

test('pages about accounts hold nothing that runs, and fit a phone', async ({ page, browser }) => {
	const seen = watch(page);
	const admin = await openPage(browser, true);
	await page.context().addCookies(await admin.context().cookies());
	await page.setViewportSize({ width: 360, height: 700 });
	for (const path of [
		'/~account',
		'/~admin',
		'/~admin/people',
		'/~admin/settings',
		'/~admin/log'
	]) {
		await page.goto(path);
		await expectInert(page, seen);
		const width = await page.evaluate(() => document.documentElement.scrollWidth);
		expect(width, path).toBeLessThanOrEqual(360);
	}
	await page.context().clearCookies();
	for (const path of ['/~sign-in', '/~sign-up']) {
		await page.goto(path);
		await expectInert(page, seen);
		const width = await page.evaluate(() => document.documentElement.scrollWidth);
		expect(width, path).toBeLessThanOrEqual(360);
	}
});

test('an admin finds the settings, and what was done', async ({ browser }) => {
	const admin = await openPage(browser, true);
	await admin.goto('/');
	await account(admin).click();
	await admin.getByRole('link', { name: 'Admin settings' }).click();
	await expect(admin.getByRole('heading', { level: 1 })).toHaveText('Overview');
	const menu = admin.getByRole('navigation', { name: 'Admin settings' });

	await menu.getByRole('link', { name: 'People' }).click();
	const name = aName('erin');
	await admin.getByLabel('Name').fill(name);
	await admin.getByLabel('Email').fill(`${name}@example.com`);
	await admin.getByRole('button', { name: 'Make the account' }).click();
	await expect(admin.getByRole('status')).toContainText(`${name} has an account.`);

	await menu.getByRole('link', { name: 'Log' }).click();
	await expect(menu.getByRole('link', { name: 'Log' })).toHaveAttribute('aria-current', 'page');
	await expect(admin.locator('main li', { hasText: `${name} made` })).toContainText(`By ${ADMIN}`);
	expect((await admin.goto('/~admin/log?before=nonsense'))?.status()).toBe(200);
	await admin.goto('/~admin/log?before=2');
	await expect(admin.locator('main')).toContainText('signed up, first and admin');

	await menu.getByRole('link', { name: 'Settings' }).click();
	await expect(admin.getByRole('button', { name: 'Anyone' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
});
