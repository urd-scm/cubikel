<!--
	A list of changesets, the latest first, on a thin line: each a disc, the sign of a person,
	or a diamond, the sign of an agent.
	A merge and the first changeset of a history say so in words.
-->
<script lang="ts">
	import { href } from '#lib/paths.ts';
	import { plural, shortId } from '#lib/format.ts';
	import type { ChangesetView } from '#lib/types.ts';
	import Author from './Author.svelte';
	import Time from './Time.svelte';

	let {
		repo,
		changesets,
		now,
		compact = false,
		continues = false
	}: {
		repo: string;
		changesets: ChangesetView[];
		now: number;
		compact?: boolean;
		/** Whether history goes on below the last one shown. */
		continues?: boolean;
	} = $props();

	function counts(c: ChangesetView): string {
		const parts: string[] = [];
		if (c.files.added) parts.push(`${c.files.added} added`);
		if (c.files.modified) parts.push(`${c.files.modified} changed`);
		if (c.files.removed) parts.push(`${c.files.removed} removed`);
		return parts.length === 0 ? 'no file changed' : parts.join(', ');
	}
</script>

<ol class={['rail', { compact, continues }]}>
	{#each changesets as c (c.id)}
		{const kind = $derived(
			c.parents.length > 1 ? 'merge' : c.parents.length === 0 ? 'root' : 'step'
		)}
		<li class={kind}>
			<span class={['node', { agent: c.agent }]} aria-hidden="true"></span>
			<div class="body">
				<a
					class="summary plain"
					href={href({ repo, view: 'changeset', rev: c.rev })}
					title={compact ? c.summary : undefined}
				>
					{c.summary || '(no message)'}
				</a>
				<p class="meta">
					<Author of={c} />
					<Time person={c.author} {now} />
					{#if !compact}
						<span
							class="counts"
							title={plural(c.files.added + c.files.modified + c.files.removed, 'file')}
						>
							{counts(c)}
						</span>
					{/if}
					{#if kind === 'merge'}<span class="tag">merge</span>{/if}
					{#if kind === 'root'}<span class="tag">first changeset</span>{/if}
				</p>
			</div>
			<a
				class="id mono plain"
				href={href({ repo, view: 'changeset', rev: c.rev })}
				title="Changeset {c.id}"
			>
				{shortId(c.id)}
			</a>
		</li>
	{/each}
</ol>

<style>
	.rail {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		position: relative;
		display: grid;
		grid-template-columns: 1.1rem minmax(0, 1fr) auto;
		gap: 0 var(--space-3);
		align-items: start;
		padding-bottom: 1.3rem;
	}
	/* In a narrow column the id goes under the message, and a long message is cut. */
	.compact li {
		grid-template-columns: 1.1rem minmax(0, 1fr);
		padding-bottom: 1rem;
	}
	.compact .summary {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
	}
	.compact .id {
		grid-column: 2;
		padding-top: 0;
	}
	.node {
		width: 0.85rem;
		height: 0.85rem;
		margin: 0.35rem 0 0 0.125rem;
		border-radius: 50%;
		background: var(--text);
	}
	.node.agent {
		border-radius: 0;
		background: var(--work);
		transform: rotate(45deg) scale(0.85);
	}
	/* The line stops before each sign. */
	li:not(:last-child)::before,
	.continues li::before {
		content: '';
		position: absolute;
		left: calc(0.55rem - 1px);
		top: 1.5rem;
		bottom: -0.05rem;
		width: 2px;
		background: var(--edge);
	}
	.summary {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-3);
		font-size: var(--small);
		color: var(--soft);
	}
	.meta .tag {
		font-size: inherit;
		color: var(--text);
	}
	.id {
		color: var(--soft);
		padding-top: 0.15rem;
	}
</style>
