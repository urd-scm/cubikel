import { expect, test } from '@playwright/test';

test('a tab pointed at takes the shape of a room, not the colour of a link', async ({ page }) => {
	await page.goto('/fixture');
	const tab = page.getByRole('navigation', { name: 'Views of fixture' }).getByRole('link', {
		name: 'History'
	});
	const look = () =>
		tab.evaluate((e) => {
			const inside = getComputedStyle(e, '::after');
			return {
				behind: getComputedStyle(e).backgroundColor,
				cut: inside.getPropertyValue('--c'),
				inside: inside.backgroundImage
			};
		});
	const rest = await look();
	expect(rest.cut).toBe('0px');
	await tab.hover();
	await expect.poll(async () => (await look()).cut).toBe('10px');
	const pointed = await look();
	expect(pointed.behind).toBe('rgba(0, 0, 0, 0)');
	expect(pointed.inside).not.toBe(rest.inside);
});
