<script lang="ts">
	import { page } from '$app/state';
	import Button from '#lib/ui/Button.svelte';
	import Sign from '#lib/ui/Sign.svelte';

	// Nobody has built this page yet, or something failed.
	const missing = $derived(page.status === 404);
</script>

<svelte:head>
	<title>{page.status} · Urd forge</title>
</svelte:head>

<section class="error">
	<Sign state={missing ? 'planned' : page.status < 500 ? 'clash' : 'failed'} size="large" />
	<div>
		<p class="soft">Error {page.status}</p>
		<h1 class="written">{page.error?.message ?? 'Something went wrong.'}</h1>
		{#if page.error?.hint}<p class="soft">{page.error.hint}</p>{/if}
		{#if page.error?.choices?.length}
			<p>Choose one:</p>
			<ul class="choices">
				{#each page.error.choices as choice (choice.href)}
					<li><a class="mono" href={choice.href}>{choice.label}</a></li>
				{/each}
			</ul>
		{/if}
		<p><Button look="line" href="/">All repositories</Button></p>
	</div>
</section>

<style>
	.error {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--space-5) var(--space-6);
		align-items: start;
		max-width: 52rem;
		padding: var(--space-6) 0;
	}
	.error > div {
		display: grid;
		gap: var(--space-3);
	}
	h1 {
		font-size: 1.8rem;
	}
	.choices {
		margin: 0;
		padding-left: var(--space-5);
	}
	@media (max-width: 40rem) {
		.error {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
