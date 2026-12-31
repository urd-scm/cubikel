<!-- A page with one form in the middle: signing in, making an account, choosing a password. -->
<script lang="ts">
	import LogoTop from '#lib/ui/LogoTop.svelte';
	import type { Snippet } from 'svelte';

	let {
		title,
		problem,
		logo = false,
		children
	}: {
		title: string;
		/** What was refused, if no field is to blame. */ problem?: string | null;
		/** Whether the logo is above the title. */ logo?: boolean;
		children: Snippet;
	} = $props();
</script>

<svelte:head>
	<title>{title} · Cubikel</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="narrow">
	{#if logo}<div class="logo"><LogoTop /></div>{/if}
	<h1>{title}</h1>
	{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
	{@render children()}
</div>

<style>
	.narrow {
		display: grid;
		gap: var(--space-5);
		max-width: 26rem;
		margin: var(--space-6) auto;
	}
	.logo {
		justify-self: center;
		margin-bottom: var(--space-3);
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
	}
	.narrow :global(form) {
		display: grid;
		gap: var(--space-5);
	}
</style>
