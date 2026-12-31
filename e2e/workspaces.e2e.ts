import { expect, test } from '@playwright/test';
import { aName, openPage, signUp } from './people';
import { Worker } from './work';

test('the workspaces of a repository are listed, read, and lead to a review', async ({
	browser
}) => {
	const [alice, workspace] = [aName('alice'), aName('parts')];
	const [page, visitor] = await Promise.all([openPage(browser), openPage(browser)]);
	await signUp(page, alice);
	const work = new Worker(alice);
	await work.commit(
		workspace,
		`${workspace}.md`,
		'the first text\n',
		'Keep the parts already sent'
	);
	await work.commit(
		workspace,
		`${workspace}-2.md`,
		'the second\n',
		'Retry with a growing delay',
		'acme,large,2.1'
	);

	await visitor.goto('/work');
	const side = visitor.getByRole('region', { name: /^Workspaces \(\d+\)$/ });
	await expect(side.getByRole('link', { name: workspace })).toBeVisible();
	await side.getByRole('link', { name: 'All workspaces' }).click();
	await expect(visitor).toHaveURL('/work/workspaces');
	await visitor.goto('/work');
	await visitor.getByRole('link', { name: 'Workspaces', exact: true }).click();
	const row = visitor.getByRole('listitem').filter({ hasText: workspace });
	await expect(row).toContainText(alice);
	await expect(row.getByRole('link', { name: /^Review/ })).toHaveCount(0);
	await row.getByRole('link', { name: workspace }).click();
	await expect(visitor).toHaveURL(`/work/workspaces/${workspace}`);
	await expect(visitor.getByRole('heading', { name: '2 changes' })).toBeVisible();
	await expect(visitor.getByText('the first text')).toBeVisible();
	await expect(visitor.getByRole('link', { name: 'Ask for a review' })).toHaveCount(0);
	// Which change an agent made is said, and which agent, on its own page.
	const changes = visitor.locator('.rail li');
	await expect(changes.first()).toContainText('with Acme Large 2.1');
	await expect(changes.last()).not.toContainText('with');
	await changes.first().getByRole('link').first().click();
	await expect(visitor.locator('.facts')).toContainText('desk-1');
	await visitor.goBack();
	await visitor.getByRole('link', { name: 'Files' }).last().click();
	await expect(visitor.getByRole('link', { name: `${workspace}.md` })).toBeVisible();

	// Its owner asks from there.
	await page.goto(`/work/workspaces/${workspace}`);
	await page.getByRole('link', { name: 'Ask for a review' }).click();
	await page.getByRole('button', { name: 'Ask for the review' }).click();
	await expect(page).toHaveURL(/\/work\/reviews\/\d+$/);
	const review = page.url();
	await visitor.goto('/work/workspaces');
	await visitor.setViewportSize({ width: 360, height: 800 });
	const wide = await visitor
		.locator('html')
		.evaluate((html) => html.scrollWidth - html.clientWidth);
	expect(wide).toBe(0);
	await row.getByRole('link', { name: /^Review #/ }).click();
	await expect(visitor).toHaveURL(review);

	const none = await visitor.goto('/work/workspaces/nothing-here');
	expect(none?.status()).toBe(404);
});
