<script lang="ts">
	import TextField from '#lib/components/TextField.svelte';
	import When from '#lib/components/When.svelte';
	import { formatDay } from '#lib/format.ts';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const problem = $derived(form?.problem ?? null);
</script>

<svelte:head>
	<title>Trash · Cubikel</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<h1>Trash</h1>
{#if data.gone && !problem}<p role="status">{data.gone} is deleted for good.</p>{/if}

{#if data.thrown.length === 0}
	{#if problem}<p class="problem" role="alert">{problem.message}</p>{/if}
	<Empty title="Nothing in the trash">
		<p class="soft">A repository you delete waits here for 30 days before it is gone.</p>
	</Empty>
{:else}
	<p class="soft">What you deleted waits here. Take it back, or delete it for good.</p>
	<ul>
		{#each data.thrown as repo (repo.name)}
			{const wrong = $derived(problem?.typed.repository === repo.name ? problem : null)}
			<li>
				<div>
					<h2>{repo.name}</h2>
					<p class="soft">
						Deleted <When at={repo.deleted} now={data.now} />, gone for good on
						{formatDay(repo.purged)}.
					</p>
					{#if wrong && wrong.field === null}
						<p class="problem" role="alert">{wrong.message}</p>
					{/if}
				</div>
				<form method="POST" action="?/restore">
					<input type="hidden" name="repository" value={repo.name} />
					<Button type="submit" look="line">Take it back</Button>
				</form>
				<details open={wrong?.form === 'purge'}>
					<summary class="btn line">Delete for good</summary>
					<form method="POST" action="?/purge">
						<input type="hidden" name="repository" value={repo.name} />
						<p>Its files, its history and its reviews can't be brought back after that.</p>
						<TextField
							label="Type {repo.name} to delete it"
							name="confirm"
							id="confirm-{repo.name}"
							value={wrong?.form === 'purge' ? wrong.typed.confirm : ''}
							problem={wrong?.field === 'confirm' ? wrong.message : null}
							autocomplete="off"
							autocapitalize="none"
							spellcheck="false"
							required
						/>
						<div><Button type="submit" look="stop">Delete {repo.name} for good</Button></div>
					</form>
				</details>
			</li>
		{/each}
	</ul>
{/if}

<style>
	h1 {
		margin: var(--space-4) 0 var(--space-3);
	}
	ul {
		list-style: none;
		margin: var(--space-5) 0 0;
		padding: 0;
		border-top: 2px solid var(--line);
	}
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--space-3) var(--space-5);
		align-items: center;
		padding: var(--space-4) 0;
		border-bottom: 2px solid var(--line);
		overflow-wrap: anywhere;
	}
	details {
		grid-column: 1 / -1;
	}
	summary {
		width: max-content;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	details form {
		display: grid;
		gap: var(--space-4);
		max-width: 34rem;
		margin-top: var(--space-4);
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
	}
	@media (max-width: 40rem) {
		li {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
