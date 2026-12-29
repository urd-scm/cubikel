<!--
	The changeset a page shows: the revision of its URL, the id it names, its message and
	author, and a link to the page at that id, which never moves.
-->
<script lang="ts">
	import { isFullId, shortId } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import type { At } from '#lib/types.ts';
	import Time from './Time.svelte';

	let {
		repo,
		at,
		now,
		permalink = null
	}: { repo: string; at: At; now: number; permalink?: string | null } = $props();

	const c = $derived(at.changeset);
</script>

<div class="at">
	<span class={['tag', { main: at.rev === 'main' }]} title="The revision of this page">
		{isFullId(at.rev) ? shortId(at.rev) : at.rev}
	</span>
	<a class="summary plain" href={href({ repo, view: 'changeset', rev: c.id })}>
		{c.summary || '(no message)'}
	</a>
	<span class="meta">
		<span>{c.author.name}</span>
		<Time person={c.author} {now} />
		<a class="mono plain" href={href({ repo, view: 'changeset', rev: c.id })}>{shortId(c.id)}</a>
		{#if permalink && !isFullId(at.rev)}
			<a href={permalink} title="This page at {c.id}, which never moves">Permalink</a>
		{/if}
	</span>
</div>

<style>
	.at {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-2) var(--space-3);
		padding: var(--space-3) var(--space-4);
		background: var(--tint);
		margin-bottom: var(--space-4);
	}
	.at > .tag:not(.main) {
		background: var(--page);
	}
	.summary {
		font-weight: 600;
		flex: 1 1 16rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-3);
		font-size: var(--small);
		color: var(--soft);
	}
</style>
