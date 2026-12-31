import { expect, test, type Page } from '@playwright/test';
import { aName, openPage, signUp } from './people';
import { letWrite, Worker } from './work';

const PLAN = '# The plan\n\nSend each part **once**.\n\n<script>alert(1)</script>\n';

const attachments = (page: Page) => page.getByRole('region', { name: /^Attachments/ });

test('what is attached to a workspace shows, and its plans follow the work that lands', async ({
	browser
}) => {
	const [alice, workspace] = [aName('alice'), aName('plan')];
	const page = await openPage(browser);
	await signUp(page, alice);
	letWrite(alice);
	const work = new Worker(alice);
	await work.commit(workspace, `${workspace}.md`, 'text\n', 'Send each part once');
	await work.attach(workspace, 'notes', 'seen.txt', 'one <b>two</b>\n');
	await work.attach(workspace, 'plan', 'plan.md', PLAN);

	await page.goto(`/work/workspaces/${workspace}`);
	await expect(attachments(page).locator('summary').first()).toContainText('plan.md');
	await expect(attachments(page).getByRole('heading', { name: 'The plan' })).toBeVisible();
	await attachments(page).getByText('seen.txt').click();
	await expect(attachments(page).getByText('one <b>two</b>')).toBeVisible();

	await page.getByRole('link', { name: 'Ask for a review' }).click();
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	await expect(attachments(page).locator('summary')).toHaveCount(2);
	const then = page.getByRole('checkbox', { name: `Then delete the workspace ${workspace}` });
	await expect(then).not.toBeChecked();
	await then.check();
	await page.getByRole('button', { name: 'Land on main' }).click();
	await expect(page.getByText('landed onto main')).toBeVisible();
	await expect(page.getByText(`${workspace}, now deleted`)).toBeVisible();
	await expect(attachments(page).locator('summary')).toHaveCount(1);
	await expect(attachments(page).locator('summary')).toContainText('plan.md');
	await page.locator('.rail').getByRole('link', { name: 'Send each part once' }).click();
	await expect(attachments(page).locator('summary')).toContainText('plan.md');
	expect((await page.request.get(`/work/workspaces/${workspace}`)).status()).toBe(404);
});

test('its owner deletes a workspace, and no one else', async ({ browser }) => {
	const [alice, bob, workspace] = [aName('alice'), aName('bob'), aName('away')];
	const [hers, his] = await Promise.all([openPage(browser), openPage(browser)]);
	await signUp(hers, alice);
	await signUp(his, bob);
	letWrite(alice);
	const work = new Worker(alice);
	await work.commit(workspace, `${workspace}.md`, 'text\n', 'Try something');
	await his.goto(`/work/workspaces/${workspace}`);
	await expect(his.getByRole('heading', { name: '1 change' })).toBeVisible();
	await expect(his.getByText('Delete this workspace')).toHaveCount(0);

	const button = hers.getByRole('button', { name: `Delete ${workspace}` });
	await hers.goto(`/work/workspaces/${workspace}`);
	await expect(button).toBeHidden();
	await hers.getByText('Delete this workspace').click();
	// It changed since the page was opened: what is deleted is what was read.
	await work.commit(workspace, `${workspace}-2.md`, 'more\n', 'Try more');
	await button.click();
	await expect(hers.getByRole('alert')).toContainText('changed since');
	await button.click();
	await expect(hers).toHaveURL('/work/workspaces');
	await expect(hers.getByRole('link', { name: workspace })).toHaveCount(0);
});
