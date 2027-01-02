import { readFileSync } from 'node:fs';
import { expect, type Browser, type Page } from '@playwright/test';

/** The password of every account the tests make. */
export const PASSWORD = 'a long password';
/** The admin the setup makes, and where the browser's state is kept once signed in. */
export const ADMIN = 'ada';
export const ADMIN_STATE = '.fixture/admin.json';

/** The code of the first account, as the backend printed it. */
export function firstCode(): string {
	const code = /^ {4}(\S+)$/m.exec(readFileSync('.fixture/backend.log', 'utf8'))?.[1];
	if (!code) throw new Error('the backend printed no code');
	return code;
}

/** An address no other test comes from. */
export function anAddress(): Record<string, string> {
	const byte = () => Math.floor(Math.random() * 254) + 1;
	return { 'x-forwarded-for': `10.${byte()}.${byte()}.${byte()}` };
}

/** A name no other test uses. */
export function aName(start: string): string {
	return `${start}-${Math.random().toString(36).slice(2, 10)}`;
}

/** A page of a browser of its own, without scripts, signed in as the admin or as no one. */
export async function openPage(browser: Browser, admin = false): Promise<Page> {
	const context = await browser.newContext({
		javaScriptEnabled: false,
		extraHTTPHeaders: anAddress(),
		storageState: admin ? ADMIN_STATE : undefined
	});
	return context.newPage();
}

export async function signUp(page: Page, name: string) {
	await page.goto('/~sign-up');
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Email').fill(`${name}@example.com`);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Make the account' }).click();
	await expect(account(page)).toContainText(name);
}

export async function signIn(page: Page, name: string, password = PASSWORD) {
	await page.goto('/~sign-in');
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
}

/** The button of the header that names who is signed in. */
export function account(page: Page) {
	return page.getByRole('banner').getByRole('button', { name: /^Your account/ });
}
