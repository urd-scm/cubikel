import { expect, test } from '@playwright/test';
import { ADMIN, ADMIN_STATE, account, anAddress, firstCode, PASSWORD } from './people';

test.use({ javaScriptEnabled: false, extraHTTPHeaders: anAddress() });

test('the first account needs the code, and is an admin', async ({ page, context }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'Sign in' }).click();
	// There is no account to sign in to yet.
	await expect(page).toHaveURL('/~sign-up');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Make the first account');

	await page.getByLabel('Code').fill('not the code');
	await page.getByLabel('Name').fill(ADMIN);
	await page.getByLabel('Email').fill(`${ADMIN}@example.com`);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Make the account' }).click();
	await expect(page.getByLabel('Code')).toHaveAttribute('aria-invalid', 'true');
	// What was typed stays, but for the password.
	await expect(page.getByLabel('Name')).toHaveValue(ADMIN);
	await expect(page.getByLabel('Email')).toHaveValue(`${ADMIN}@example.com`);
	await expect(page.getByLabel('Password')).toHaveValue('');

	await page.getByLabel('Code').fill(firstCode());
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Make the account' }).click();
	await expect(page).toHaveURL('/');
	await account(page).click();
	await expect(page.getByRole('link', { name: 'Admin settings' })).toBeVisible();
	await context.storageState({ path: ADMIN_STATE });
});
