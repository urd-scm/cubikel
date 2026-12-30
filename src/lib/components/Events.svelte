<!-- What was done to accounts and settings, and by whom. -->
<script lang="ts">
	import { relativeTime } from '#lib/format.ts';
	import type { Happened } from '#lib/people.ts';

	let { events, now }: { events: Happened[]; now: number } = $props();
</script>

<ul>
	{#each events as event (event.id)}
		<li>
			<span class="what">
				{#if event.account}<b>{event.account}</b>{:else if event.subject}<b>{event.subject}</b>{/if}
				{event.what}
				{#if event.account && event.subject}<b>{event.subject}</b>{/if}
			</span>
			<span class="soft">
				{event.by === null ? 'On the machine' : event.by === event.account ? '' : `By ${event.by}`}
			</span>
			<time class="soft" datetime={new Date(event.at * 1000).toISOString()}>
				{relativeTime(event.at, now)}
			</time>
		</li>
	{/each}
</ul>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 2px solid var(--line);
	}
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 12rem 9rem;
		gap: var(--space-1) var(--space-4);
		padding: var(--space-3) 0;
		border-bottom: 2px solid var(--line);
		overflow-wrap: anywhere;
	}
	time {
		text-align: right;
	}
	@media (max-width: 40rem) {
		li {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.what {
			grid-column: 1 / -1;
		}
	}
</style>
