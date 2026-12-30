<!-- The settings of the whole forge, for its admins: apart from what everyone sees. -->
<script lang="ts">
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const pages = [
		{ href: '/~admin', label: 'Overview' },
		{ href: '/~admin/people', label: 'People' },
		{ href: '/~admin/organizations', label: 'Organizations' },
		{ href: '/~admin/repositories', label: 'Repositories' },
		{ href: '/~admin/settings', label: 'Settings' },
		{ href: '/~admin/log', label: 'Log' }
	];
</script>

<div class="admin">
	<div class="side">
		<p class="title">Admin settings</p>
		<nav class="nav" aria-label="Admin settings">
			{#each pages as { href, label } (href)}
				<a {href} aria-current={page.url.pathname === href ? 'page' : undefined}>{label}</a>
			{/each}
		</nav>
	</div>
	<div class="shown">
		{@render children()}
	</div>
</div>

<style>
	.admin {
		display: grid;
		grid-template-columns: 13rem minmax(0, 1fr);
		gap: var(--space-6);
		align-items: start;
		margin-top: var(--space-4);
	}
	.title {
		padding: 0 0.8rem var(--space-3);
		color: var(--soft);
	}
	.shown {
		min-width: 0;
	}
	.shown :global(h1) {
		margin-bottom: var(--space-5);
	}
	@media (max-width: 60rem) {
		.admin {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-5);
		}
		.title {
			padding-left: 0;
		}
		nav {
			display: flex;
			flex-wrap: wrap;
		}
	}
</style>
