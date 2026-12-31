import { expect, test } from '@playwright/test';

// The name with the whole animal where there is room, its head alone where there is not.
for (const [where, width, shown, hidden] of [
	['a wide screen', 1200, 'svg.full', 'svg.head'],
	['a phone', 390, 'svg.head', 'svg.full']
] as const)
	test(`the logo of the top bar on ${where}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 700 });
		await page.goto('/');
		await expect(page).toHaveTitle('Repositories · Cubikel');
		const home = page.getByRole('link', { name: 'Cubikel: all repositories' });
		await expect(home.locator(shown)).toBeVisible();
		await expect(home.locator(hidden)).toBeHidden();
		const bar = (await page.getByRole('banner').boundingBox())!;
		const logo = (await home.locator(shown).boundingBox())!;
		expect(logo.y).toBeGreaterThanOrEqual(bar.y);
		expect(logo.y + logo.height).toBeLessThanOrEqual(bar.y + bar.height);
	});
