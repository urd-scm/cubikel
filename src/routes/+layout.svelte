<script lang="ts">
	import '@fontsource-variable/archivo';
	import '@fontsource-variable/jetbrains-mono';
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	// The Latin files of the fonts every page shows, asked for with the page rather than after its styles.
	import textFont from '@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2?url';
	import titleFont from '#lib/ui/fonts/urd-walls-cut-bold.woff2?url';
	import codeFont from '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2?url';
	import script from '#lib/page.js?raw';
	import { otherName } from '#lib/people.ts';
	import Button from '#lib/ui/Button.svelte';
	import Logo from '#lib/ui/Logo.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	const themes = [
		{ value: 'system', label: 'System' },
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' }
	] as const;
	const current = $derived(data.theme ?? 'system');
	// Back to the page being read, unless it is one of those about accounts.
	const here = $derived(page.url.pathname + page.url.search);
	const signIn = $derived(
		here === '/' || here.startsWith('/~')
			? '/~sign-in'
			: `/~sign-in?back=${encodeURIComponent(here)}`
	);

	// A page that is not there has nothing to follow, and says nothing of why.
	const live = $derived(page.status === 200 ? data.live : undefined);
</script>

<svelte:head>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html `<script>${script}<${'/'}script>`}
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<link rel="preload" href={textFont} as="font" type="font/woff2" crossorigin="anonymous" />
	<link rel="preload" href={titleFont} as="font" type="font/woff2" crossorigin="anonymous" />
	<link rel="preload" href={codeFont} as="font" type="font/woff2" crossorigin="anonymous" />
</svelte:head>

<a class="skip" href="#main">Skip to content</a>

<header class="site">
	<div class="inner">
		<a class="home" href="/" aria-label="Cubikel: all repositories">
			<Logo />
		</a>
		{#if data.account}
			{const account = $derived(data.account)}
			<div class="me">
				<Menu id="new" short end look="plain" name="Make something" label="New">
					{#if data.makesRepositories}
						<a href="/~new-repository"><span>Repository</span></a>
					{/if}
					<a href="/~new-organization"><span>Organization</span></a>
				</Menu>
				<Menu id="me" short end name="Your account:" label={account.name}>
					{#if otherName(account)}<p class="group">{account.displayName}</p>{/if}
					<a href="/{account.name}"><span>Profile</span></a>
					<a href="/~account"><span>Account</span></a>
					{#if account.admin}<a href="/~admin"><span>Admin settings</span></a>{/if}
					<hr />
					<button type="submit" form="sign-out">Sign out</button>
				</Menu>
				<form id="sign-out" method="POST" action="/~sign-in?/out"></form>
			</div>
		{:else if data.accounts}
			<div class="me">
				<Button look="line" size="small" href={signIn}>Sign in</Button>
			</div>
		{/if}
	</div>
</header>

<main id="main" data-live={live} data-at={live && data.at}>
	{@render children()}
</main>

<footer class="site">
	<div class="inner">
		<p class="about">
			Cubikel, a forge for Urd repositories. <a href="https://github.com/urd-vcs/cubikel">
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
		padding: var(--space-1) var(--space-2);
		margin-left: calc(var(--space-2) * -1);
	}
	.home:hover {
		background: none;
	}
	.me {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		margin-left: auto;
		min-width: 0;
	}
	.me > :global(.menus) {
		min-width: 0;
	}
	.me > :global(.menus:first-child) {
		flex: none;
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
