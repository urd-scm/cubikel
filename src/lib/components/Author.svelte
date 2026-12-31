<!-- Who made a changeset: a person, and the agent that made it for them, if they say one. -->
<script lang="ts">
	import ModelSign from './ModelSign.svelte';
	import type { ChangesetView } from '#lib/types.ts';

	let { of }: { of: ChangesetView } = $props();
</script>

<span class="author">
	{of.author.name}{#if of.agent}, with <span class="agent" title={of.agent.model}>
			<ModelSign model={of.agent.model} small />
			{of.agent.name}
		</span>{/if}
</span>

<style>
	.agent {
		white-space: nowrap;
	}
</style>
