<!-- A page with one form in the middle: signing in, making an account, choosing a password. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		problem,
		children
	}: {
		title: string;
		/** What was refused, if no field is to blame. */ problem?: string | null;
		children: Snippet;
	} = $props();
</script>

<svelte:head>
	<title>{title} · Urd forge</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="narrow">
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
	.problem {
		color: var(--bad);
		font-weight: 600;
	}
	.narrow :global(form) {
		display: grid;
		gap: var(--space-5);
	}
</style>
