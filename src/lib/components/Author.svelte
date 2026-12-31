<!-- Who made a changeset: a person, and the agent that made it for them, if they say one. -->
<script lang="ts">
	import type { ChangesetView } from '#lib/types.ts';

	let { of }: { of: ChangesetView } = $props();
</script>

<span class="author">
	{of.author.name}{#if of.agent}, <span class="agent" title={of.agent.model}>
			<span class="mark" aria-hidden="true"></span>with {of.agent.name}
		</span>{/if}
</span>

<style>
	.agent {
		white-space: nowrap;
	}
	.mark {
		display: inline-block;
		width: 0.5rem;
		height: 0.5rem;
		margin: 0 0.4rem 0.05rem 0.15rem;
		background: var(--work);
		transform: rotate(45deg);
	}
</style>
