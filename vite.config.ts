import { readFileSync, writeFileSync } from 'node:fs';
import type { Adapter } from '@sveltejs/kit';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';

/**
 * The Node server refuses bodies over 512 KiB unless its environment says otherwise. People send
 * pictures: 10 MiB is the default here, and `BODY_SIZE_LIMIT` still changes it.
 */
function sized(adapter: Adapter): Adapter {
	return {
		...adapter,
		async adapt(builder) {
			await adapter.adapt(builder);
			writeFileSync('build/limits.js', "process.env.BODY_SIZE_LIMIT ??= '10M';\n");
			const index = readFileSync('build/index.js', 'utf8');
			writeFileSync('build/index.js', `import './limits.js';\n${index}`);
		}
	};
}

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Runes mode for the project's own components, whatever libraries use.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: sized(adapter())
		})
	],
	build: {
		// Every asset is a file of the forge: the pages' policy allows fonts and styles from
		// the forge itself, not inlined as data URLs.
		assetsInlineLimit: 0
	},
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
