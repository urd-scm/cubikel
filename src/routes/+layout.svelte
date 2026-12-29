<script lang="ts">
	import '@fontsource-variable/archivo';
	import '@fontsource-variable/jetbrains-mono';
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	// The Latin files of the fonts every page shows, asked for with the page rather than after its styles.
	import textFont from '@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2?url';
	import titleFont from '#lib/ui/fonts/urd-walls-cut-bold.woff2?url';
	import codeFont from '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2?url';
	import Wordmark from '#lib/ui/Wordmark.svelte';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	const themes = [
		{ value: 'system', label: 'System' },
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' }
	] as const;
	const current = $derived(data.theme ?? 'system');
</script>

<svelte:head>
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<link rel="preload" href={textFont} as="font" type="font/woff2" crossorigin="anonymous" />
	<link rel="preload" href={titleFont} as="font" type="font/woff2" crossorigin="anonymous" />
	<link rel="preload" href={codeFont} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

<a class="skip" href="#main">Skip to content</a>

<header class="site">
	<div class="inner">
		<a class="home" href="/" aria-label="Urd forge: all repositories">
			<Wordmark height={24} />
		</a>
	</div>
</header>

<main id="main">
	{@render children()}
</main>

<footer class="site">
	<div class="inner">
		<p class="about">
			A read-only forge for Urd repositories. <a href="https://github.com/urd-scm/forge">
				Its source
			</a>.
		</p>
		<form method="POST" action="/?/theme" class="themes">
			<input type="hidden" name="back" value={page.url.pathname + page.url.search} />
			<span id="theme-label" class="soft">Colours</span>
			<span class="segments" role="group" aria-labelledby="theme-label">
				{#each themes as theme (theme.value)}
					<button
						type="submit"
						name="theme"
						value={theme.value}
						aria-pressed={current === theme.value}
					>
						{theme.label}
					</button>
				{/each}
			</span>
		</form>
	</div>
</footer>

<style>
	.skip {
		position: absolute;
		left: var(--space-4);
		top: -4rem;
		background: var(--float);
		border: 4px solid var(--edge);
		padding: var(--space-2) var(--space-3);
		z-index: 10;
	}
	.skip:focus {
		top: var(--space-2);
	}
	.inner {
		max-width: var(--wide);
		margin: 0 auto;
		padding: 0 var(--space-5);
		display: flex;
		align-items: center;
		gap: var(--space-4);
	}
	header.site {
		border-bottom: 2px solid var(--line);
	}
	header.site .inner {
		height: 3.5rem;
	}
	.home {
		display: block;
		color: var(--text);
		padding: var(--space-2);
		margin-left: calc(var(--space-2) * -1);
	}
	.home:hover {
		background: none;
	}
	main {
		max-width: var(--wide);
		margin: 0 auto;
		padding: var(--space-5) var(--space-5) var(--space-7);
		min-height: 75vh;
	}
	footer.site {
		border-top: 2px solid var(--line);
		font-size: var(--small);
	}
	footer.site .inner {
		justify-content: space-between;
		flex-wrap: wrap;
		padding-top: var(--space-4);
		padding-bottom: var(--space-5);
	}
	.about {
		color: var(--soft);
	}
	.themes {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}
	@media (max-width: 40rem) {
		.inner,
		main {
			padding-left: var(--space-4);
			padding-right: var(--space-4);
		}
	}
</style>
