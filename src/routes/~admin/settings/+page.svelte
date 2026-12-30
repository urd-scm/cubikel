<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const problem = $derived(form && 'problem' in form ? form.problem : null);
	const done = $derived(form && 'done' in form ? form.done : null);
</script>

<svelte:head>
	<title>Settings · Admin settings · Urd forge</title>
</svelte:head>

<h1>Settings</h1>

<section>
	<h2>Who makes accounts</h2>
	<p class="soft">
		When only admins do, a new person gets a link from one of them to choose a password.
	</p>
	{#if data.fixed}
		<p>
			{data.open ? 'Anyone can make one.' : 'Only admins do.'}
			The configuration of this forge says it, so it can't be changed here.
		</p>
	{:else}
		<form method="POST" action="?/open">
			<div class="segments" role="group" aria-label="Who makes accounts">
				<button type="submit" name="to" value="anyone" aria-pressed={data.open}>Anyone</button>
				<button type="submit" name="to" value="admins" aria-pressed={!data.open}>
					Admins only
				</button>
			</div>
		</form>
	{/if}
	{#if done}<p role="status">{done}</p>{/if}
	{#if problem}<p class="problem" role="alert">{problem.message}</p>{/if}
</section>

<style>
	section {
		display: grid;
		gap: var(--space-3);
		justify-items: start;
		max-width: 40rem;
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
	}
</style>
