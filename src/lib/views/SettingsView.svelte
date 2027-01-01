<!-- The settings of a repository made on the forge, for its owner. -->
<script lang="ts">
	import ReadsField from '#lib/components/ReadsField.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import TextField from '#lib/components/TextField.svelte';
	import { besideOwner } from '#lib/paths.ts';
	import type { Problem } from '#lib/server/accounts.ts';
	import type { SettingsPage } from '#lib/server/repositories.ts';
	import Button from '#lib/ui/Button.svelte';

	let { page, problem }: { page: SettingsPage; problem: Problem | null } = $props();
	const { repo, made } = $derived(page);
	const of = (form: string) => (problem?.form === form ? problem : null);
	const reads = $derived(of('change')?.typed.reads ?? (made.public ? 'anyone' : 'owner'));
</script>

<svelte:head>
	<title>Settings · {repo} · Cubikel</title>
</svelte:head>

<RepoHeader {repo} description={made.description} tab="settings" />

<div class="parts">
	<section>
		<h2>About</h2>
		<form method="POST" action="?/change">
			{#if of('change')?.field === null}
				<p class="problem" role="alert">{problem?.message}</p>
			{/if}
			<TextField
				label="Description"
				name="about"
				value={of('change')?.typed.about ?? made.description}
				hint="A line about it. It can be empty."
				problem={of('change')?.field === 'about' ? problem?.message : null}
				autocomplete="off"
				maxlength={160}
			/>
			<ReadsField reads={reads === 'owner' ? 'owner' : 'anyone'} />
			<div class="act">
				<Button type="submit" look="line">Save</Button>
				{#if page.done === 'changed' && !problem}<p role="status">Saved.</p>{/if}
			</div>
		</form>
	</section>

	<section>
		<div>
			<h2>Name</h2>
			<p class="soft">
				The address it has now leads to the new one, until another repository takes it.
			</p>
		</div>
		<form method="POST" action="?/rename">
			{#if of('rename')?.field === null}
				<p class="problem" role="alert">{problem?.message}</p>
			{/if}
			<TextField
				label="Name"
				name="name"
				value={of('rename')?.typed.name ?? besideOwner(repo, made.owner)}
				problem={of('rename')?.field === 'name' ? problem?.message : null}
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				maxlength={64}
				required
			/>
			<div class="act">
				<Button type="submit" look="line">Rename</Button>
				{#if page.done === 'renamed' && !problem}<p role="status">Renamed.</p>{/if}
			</div>
		</form>
	</section>

	<section>
		<div>
			<h2>Delete</h2>
			<p class="soft">It stays 30 days in the trash, where you can take it back.</p>
		</div>
		<form method="POST" action="?/remove">
			{#if of('remove')}<p class="problem" role="alert">{problem?.message}</p>{/if}
			<p>No one reads it from then on, and its open reviews wait.</p>
			<div><Button type="submit" look="stop">Put {repo} in the trash</Button></div>
		</form>
	</section>
</div>

<style>
	.parts {
		display: grid;
		gap: var(--space-7);
		margin-top: var(--space-6);
	}
	section {
		display: grid;
		grid-template-columns: 16rem minmax(0, 34rem);
		gap: var(--space-4) var(--space-6);
		overflow-wrap: anywhere;
	}
	form {
		display: grid;
		gap: var(--space-5);
		align-content: start;
	}
	.act {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3) var(--space-4);
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
	}
	@media (max-width: 60rem) {
		section {
			grid-template-columns: minmax(0, 34rem);
		}
	}
</style>
