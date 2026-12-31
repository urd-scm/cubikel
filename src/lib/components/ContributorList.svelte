<!-- People and agents, each with how many changes they made. -->
<script lang="ts">
	import ModelSign from './ModelSign.svelte';
	import { plural } from '#lib/format.ts';
	import type { Contributor } from '#lib/server/contributors.ts';
	import Who from '#lib/ui/Who.svelte';

	let { of }: { of: Contributor[] } = $props();
</script>

<ul>
	{#each of as { name, model, changes } (`${model} ${name}`)}
		<li>
			{#if model !== null}<ModelSign {model} />{:else}<Who {name} />{/if}
			<span class="name" title={model}>{name}</span>
			<span class="soft">{plural(changes, 'change')}</span>
		</li>
	{/each}
</ul>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		--s: 1.8rem;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: var(--space-3);
		align-items: center;
		padding: var(--space-2) 0;
		border-bottom: 2px solid var(--line);
	}
	li > :global(.who) {
		--s: inherit;
	}
	.name {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.soft {
		font-size: var(--small);
	}
</style>
