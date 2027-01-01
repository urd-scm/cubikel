<!--
	The changeset a page shows: the revision of its URL, the id it names, its message and
	author, and a link to the page at that id, which never moves.
-->
<script lang="ts">
	import { isFullId, shortId } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import type { At } from '#lib/types.ts';
	import type { Names } from '#lib/revisions.ts';
	import Revisions from './Revisions.svelte';
	import Author from './Author.svelte';
	import Time from './Time.svelte';

	let {
		repo,
		at,
		now,
		names,
		view,
		path = '',
		permalink = null
	}: {
		repo: string;
		at: At;
		now: number;
		/** What the menu of revisions lists, and the view and path its choices keep. */
		names: Names;
		view: 'tree' | 'blob';
		path?: string;
		permalink?: string | null;
	} = $props();

	const c = $derived(at.changeset);
</script>

<div class="at">
	<Revisions {repo} rev={at.rev} {view} {path} {names} />
	<a class="summary plain" href={href({ repo, view: 'changeset', rev: c.rev })}>
		{c.summary || '(no message)'}
	</a>
	<span class="meta">
		<Author of={c} />
		<Time person={c.author} {now} />
		<a class="mono plain" href={href({ repo, view: 'changeset', rev: c.rev })}>{shortId(c.id)}</a>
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
