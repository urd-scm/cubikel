<script lang="ts">
	import TextField from '#lib/components/TextField.svelte';
	import { href } from '#lib/paths.ts';
	import Button from '#lib/ui/Button.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const problem = $derived(form && 'problem' in form ? form.problem : null);
	const done = $derived(form && 'done' in form ? form.done : null);
</script>

<svelte:head>
	<title>Repositories · Admin settings · Cubikel</title>
</svelte:head>

<h1>Repositories</h1>
<p class="soft">
	The configuration of the forge lists them; the ones people made here are theirs to change. An
	owner is a person or an organization. It gives no right on the Urd server.
</p>

<datalist id="owners">
	{#each data.names as name (name)}<option value={name}></option>{/each}
</datalist>

<ul>
	{#each data.shown as repo (repo.name)}
		{const wrong = $derived(problem?.form === repo.name ? problem : null)}
		<li>
			<div>
				<a class="plain" href={href({ repo: repo.name, view: 'home' })}><b>{repo.name}</b></a>
				{#if repo.description}<p class="soft">{repo.description}</p>{/if}
			</div>
			<form method="POST">
				<input type="hidden" name="repository" value={repo.name} />
				<TextField
					label="Owner"
					name="owner"
					id="owner-{repo.name}"
					value={wrong?.typed.owner ?? repo.owner}
					problem={wrong?.message}
					list="owners"
					placeholder="No one"
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					maxlength={39}
				/>
				<Button type="submit" look="line">Save</Button>
				{#if done === repo.name}<p role="status">Saved.</p>{/if}
			</form>
		</li>
	{/each}
</ul>

<style>
	h1 + p {
		margin-bottom: var(--space-5);
		max-width: 40rem;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 2px solid var(--line);
	}
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 22rem;
		gap: var(--space-3) var(--space-5);
		align-items: center;
		padding: var(--space-4) 0;
		border-bottom: 2px solid var(--line);
		overflow-wrap: anywhere;
	}
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--space-2) var(--space-3);
		align-items: end;
	}
	@media (max-width: 60rem) {
		li {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
