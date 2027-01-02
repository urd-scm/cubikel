import { crc32, deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { aName, openPage, signUp } from './people';

/** A PNG file of one colour. */
function png(wide: number, high: number, colour: [number, number, number]): Buffer {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type), data]);
		const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
		size.writeUInt32BE(data.length);
		sum.writeUInt32BE(crc32(body));
		return Buffer.concat([size, body, sum]);
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(wide, 0);
	head.writeUInt32BE(high, 4);
	head.set([8, 2], 8);
	const row = Buffer.from([0, ...Array.from({ length: wide }, () => colour).flat()]);
	return Buffer.concat([
		Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
		chunk('IHDR', head),
		chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: high }, () => row)))),
		chunk('IEND', Buffer.alloc(0))
	]);
}

/** Chooses a file in a form, and sends it. */
async function send(page: Page, form: 'Profile picture' | 'Banner', name: string, content: Buffer) {
	const file = { name, mimeType: 'image/png', buffer: content };
	await page.getByLabel(`${form}: a file`).setInputFiles(file);
	const which = form === 'Banner' ? 'banner' : 'picture';
	await page.getByRole('button', { name: `Save the ${which}` }).click();
}

const size = (page: Page, selector: string) =>
	page
		.locator(selector)
		.first()
		.evaluate((of: HTMLImageElement) => [of.naturalWidth, of.naturalHeight]);

test('a person chooses their pictures, and takes them back', async ({ browser }) => {
	const [page, visitor] = [await openPage(browser), await openPage(browser)];
	const alice = aName('alice');
	await signUp(page, alice);
	await page.goto('/~account');
	await send(page, 'Profile picture', 'me.png', png(700, 500, [200, 60, 90]));
	await expect(page.getByRole('status')).toHaveText('Saved.');
	// More than the 512 KiB a form is given unless asked otherwise.
	const wide = Buffer.concat([png(2000, 500, [40, 90, 160]), Buffer.alloc(1_000_000)]);
	await send(page, 'Banner', 'wide.png', wide);
	await expect(page.getByRole('status')).toHaveText('Saved.');

	await visitor.goto(`/${alice}`);
	expect(await size(visitor, 'main img.who')).toEqual([320, 320]);
	expect(await size(visitor, 'main img.banner')).toEqual([1280, 320]);
	const address = await visitor.locator('main img.who').getAttribute('src');
	const answer = await visitor.request.get(address ?? '');
	expect(answer.headers()).toMatchObject({
		'content-type': 'image/png',
		'cache-control': 'public, max-age=31536000, immutable',
		'x-content-type-options': 'nosniff'
	});

	await page.goto('/~account');
	await page.getByRole('button', { name: 'Remove it' }).first().click();
	await page.getByRole('button', { name: 'Remove it' }).click();
	await expect(page.getByRole('button', { name: 'Remove it' })).toHaveCount(0);
	await visitor.goto(`/${alice}`);
	await expect(visitor.locator('main img')).toHaveCount(0);
	expect((await visitor.request.get(address ?? '')).status()).toBe(404);
	expect((await visitor.request.get('/~picture/..%2F..%2Fhealthz')).status()).toBe(404);
});

test('a file that is no picture is refused, and says why', async ({ browser }) => {
	const page = await openPage(browser);
	await signUp(page, aName('alice'));
	await page.goto('/~account');
	await page.getByRole('button', { name: 'Save the picture' }).click();
	await expect(page.getByRole('alert')).toHaveText('Choose a file first.');
	await send(page, 'Banner', 'a.png', Buffer.from('<svg onload="alert(1)"/>'));
	await expect(page.getByRole('alert')).toContainText('PNG, JPEG, WebP or GIF');
	await send(page, 'Banner', 'a.png', Buffer.alloc(9 * 1024 * 1024));
	await expect(page.getByRole('alert')).toContainText('too large');
	await send(page, 'Banner', 'a.png', Buffer.alloc(11 * 1024 * 1024));
	await expect(page.getByRole('alert')).toContainText('too large');
});

test('the only owner of an organization cannot leave it, but deletes it', async ({ browser }) => {
	const [hers, his] = [await openPage(browser), await openPage(browser)];
	const [alice, bob, acme] = [aName('alice'), aName('bob'), aName('acme')];
	await signUp(hers, alice);
	await signUp(his, bob);
	await hers.goto('/~new-organization');
	await hers.locator('#name').fill(acme);
	await hers.getByRole('button', { name: 'Make the organization' }).click();
	await hers.goto(`/~organization/${acme}`);
	await expect(hers.getByText('You are the only owner.')).toBeVisible();
	await expect(hers.getByRole('button', { name: `Change ${alice}` })).toHaveCount(0);

	await send(hers, 'Profile picture', 'acme.png', png(40, 40, [20, 120, 80]));
	await hers.getByLabel('Add someone by their name').fill(bob);
	await hers.getByRole('button', { name: 'Add as a member' }).click();
	await expect(hers.getByRole('button', { name: `Change ${alice}` })).toHaveCount(0);
	await his.goto(`/${acme}`);
	expect(await size(his, 'main img.who.large')).toEqual([40, 40]);

	const confirm = hers.getByLabel(`Type ${acme} to delete it for good`);
	const remove = hers.getByRole('button', { name: 'Delete the organization' });
	await confirm.fill('another');
	await remove.click();
	await expect(confirm).toHaveAttribute('aria-invalid', 'true');
	await confirm.fill(acme);
	await remove.click();
	await expect(hers).toHaveURL(`/${alice}`);
	await expect(hers.getByRole('link', { name: acme })).toHaveCount(0);
	expect((await his.goto(`/${acme}`))?.status()).toBe(404);
});
