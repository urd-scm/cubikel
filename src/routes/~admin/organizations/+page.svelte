<script lang="ts">
	import { plural } from '#lib/format.ts';
	import Button from '#lib/ui/Button.svelte';
	import Who from '#lib/ui/Who.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Organizations · Admin settings · Urd forge</title>
</svelte:head>

<div class="top">
	<h1>Organizations</h1>
	<Button href="/~new-organization">New organization</Button>
</div>

{#if data.organizations.length === 0}
	<p class="soft">
		{data.first
			? 'There is none yet. Anyone with an account can make one.'
			: 'None is after this name.'}
	</p>
{:else}
	<ul>
		{#each data.organizations as organization (organization.name)}
			<li>
				<Who name={organization.name} />
				<div>
					<a class="plain" href="/{organization.name}"><b>{organization.name}</b></a>
					<span class="soft">{organization.displayName}</span>
					<p class="soft">
						{plural(organization.members, 'member')},
						{plural(organization.repositories, 'repository', 'repositories')}
					</p>
				</div>
				<Button look="line" size="small" href="/~organization/{organization.name}">Settings</Button>
			</li>
		{/each}
	</ul>
{/if}
<p class="turns">
	{#if !data.first}<Button look="line" size="small" href="/~admin/organizations">
			First page
		</Button>{/if}
	{#if data.more}
		<Button
			look="line"
			size="small"
			href="/~admin/organizations?after={encodeURIComponent(data.organizations.at(-1)?.name ?? '')}"
		>
			Next page
		</Button>
	{/if}
</p>

<style>
	.top {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: start;
		gap: 0 var(--space-4);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 2px solid var(--line);
	}
	li {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: var(--space-4);
		align-items: center;
		padding: var(--space-3) 0;
		border-bottom: 2px solid var(--line);
		overflow-wrap: anywhere;
	}
	.turns {
		display: flex;
		gap: var(--space-3);
		margin-top: var(--space-4);
	}
</style>
