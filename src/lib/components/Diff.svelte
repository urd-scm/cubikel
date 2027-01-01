<!-- A page of a diff: a heading, the files it is about, then each with its hunks. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { plural } from '#lib/format.ts';
	import type { Talk } from '#lib/threads.ts';
	import type { DiffView } from '#lib/types.ts';
	import Button from '#lib/ui/Button.svelte';
	import DiffFile from './DiffFile.svelte';

	let {
		repo,
		changeset,
		diff,
		self,
		talk = null,
		children
	}: {
		repo: string;
		/** The revision compared to, as links name it. */
		changeset: string;
		diff: DiffView;
		/** The address of the page, for its other pages. It may have a query. */
		self: string;
		/** What is said of its lines, on the page of a review. */
		talk?: Talk | null;
		/** What is compared. */
		children: Snippet;
	} = $props();
	const nextPage = $derived(
		diff.next === null
			? null
			: `${self}${self.includes('?') ? '&' : '?'}after=${encodeURIComponent(diff.next)}`
	);
	const totals = $derived(
		diff.files.reduce(
			(sum, f) => ({ added: sum.added + f.added, removed: sum.removed + f.removed }),
			{ added: 0, removed: 0 }
		)
	);
</script>

<section aria-labelledby="diff-title">
	<div class="diff-head">
		<h2 id="diff-title">
			{@render children()}
		</h2>
		<p class="soft totals">
			{#if diff.after !== null}Files after <span class="mono">{diff.after}</span>:{/if}
			{plural(diff.files.length, 'file')} on this page,
			<span class="plus">+{totals.added}</span> <span class="minus">−{totals.removed}</span>
		</p>
	</div>
	{#if diff.after !== null}
		<p class="paging"><Button look="line" href={self}>Back to the first files</Button></p>
	{/if}
	{#if diff.files.length > 1}
		<nav aria-label="Files on this page">
			<ol class="toc">
				{#each diff.files as f (f.anchor)}
					<li>
						<a class="plain" href="#{f.anchor}">{f.path}</a>
						<span class="soft">{f.label}</span>
						{#if f.added || f.removed}<span class="plus">+{f.added}</span><span class="minus">
								−{f.removed}
							</span>{/if}
					</li>
				{/each}
			</ol>
		</nav>
	{/if}
	{#each diff.files as file (file.anchor)}
		<DiffFile {repo} {changeset} parent={diff.fromRev} {file} {nextPage} {talk} />
	{:else}
		<p class="soft">No file differs.</p>
	{/each}
	{#if nextPage}
		<p class="paging"><Button look="line" href={nextPage} rel="next">Next files</Button></p>
	{/if}
	<p class="limits soft">{diff.limits}</p>
</section>

<style>
	.diff-head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--space-2) var(--space-4);
		margin-bottom: var(--space-3);
	}
	.diff-head h2 {
		font-size: 1.5rem;
	}
	.totals,
	.limits {
		font-size: var(--small);
	}
	.plus,
	.minus {
		font-family: var(--mono);
		font-size: 0.85rem;
		white-space: nowrap;
	}
	.plus {
		color: var(--link);
	}
	.minus {
		color: var(--bad);
	}
	.toc {
		list-style: none;
		margin: 0 0 var(--space-5);
		padding: var(--space-3) var(--space-4);
		background: var(--tint);
		font-size: var(--small);
		columns: 2 24rem;
		column-gap: var(--space-6);
	}
	.toc li {
		display: flex;
		gap: var(--space-2);
		padding: 0.1rem 0;
		break-inside: avoid;
	}
	.toc a {
		line-height: 1.5rem;
		overflow-wrap: anywhere;
		flex: 1 1 auto;
		min-width: 0;
	}
	.paging {
		margin: var(--space-4) 0;
	}
	.limits {
		margin-top: var(--space-5);
	}
</style>
