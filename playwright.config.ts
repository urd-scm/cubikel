import { defineConfig, devices } from '@playwright/test';

// The end-to-end tests browse the fixture (`npm run fixture`) through a built forge, as a
// reader would: `urdd` serves the fixture's data folder, the forge reads it.
//
// The forge's backend is served too, on a database made anew: see scripts/backend.mjs.
//
// `URD_BIN` names the folder of Urd's binaries (default `.urd-target/release`).

const URD_BIN = process.env.URD_BIN ?? '.urd-target/release';
const FORGE_PORT = 4180;
const CI = Boolean(process.env.CI);

export default defineConfig({
	testDir: 'e2e',
	testMatch: '**/*.e2e.ts',
	fullyParallel: true,
	forbidOnly: CI,
	retries: 0,
	workers: CI ? 2 : 4,
	reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: {
		baseURL: `http://127.0.0.1:${FORGE_PORT}`,
		trace: 'retain-on-failure'
	},
	projects: [
		// The first account can be made once: what needs an admin comes after.
		{
			name: 'first account',
			testMatch: 'first-account.setup.ts',
			use: { ...devices['Desktop Chrome'] }
		},
		{
			name: 'chromium',
			use: { ...devices['Desktop Chrome'] },
			dependencies: ['first account']
		}
	],
	webServer: [
		{
			command: `${URD_BIN}/urdd serve .fixture/data`,
			url: 'http://127.0.0.1:7790/healthz',
			reuseExistingServer: !CI,
			stdout: 'ignore',
			stderr: 'pipe'
		},
		{
			command: 'node scripts/backend.mjs',
			url: 'http://127.0.0.1:7795/healthz',
			// Its database is made anew each time.
			reuseExistingServer: false,
			stdout: 'ignore',
			stderr: 'pipe'
		},
		{
			command: 'node build',
			url: `http://127.0.0.1:${FORGE_PORT}/`,
			reuseExistingServer: false,
			env: {
				FORGE_CONFIG: 'e2e/forge.config.json',
				HOST: '127.0.0.1',
				PORT: String(FORGE_PORT),
				// Each test comes from an address of its own, as the limits are by address.
				ADDRESS_HEADER: 'x-forwarded-for',
				ORIGIN: `http://127.0.0.1:${FORGE_PORT}`
			}
		}
	]
});
