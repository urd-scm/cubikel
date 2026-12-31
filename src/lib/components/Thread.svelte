<!-- A thread: what it is on if that isn't just above it, its comments, and the ways to go on. -->
<script lang="ts">
	import type { Problem } from '#lib/server/accounts.ts';
	import { plural } from '#lib/format.ts';
	import { anchorOfComment, type ThreadView } from '#lib/threads.ts';
	import Button from '#lib/ui/Button.svelte';
	import Who from '#lib/ui/Who.svelte';
	import Prose from './Prose.svelte';
	import When from './When.svelte';
	import Writing from './Writing.svelte';

	let {
		thread,
		now,
		signedIn,
		act,
		problem = null,
		origin = null
	}: {
		thread: ThreadView;
		now: number;
		signedIn: boolean;
		/** The address a form of the page is sent to, for the name of an action. */
		act: (action: string) => string;
		/** Why the last form of the page was refused. */
		problem?: Problem | null;
		/** The page that shows the line it is on; null if there is nothing to say of it. */
		origin?: { href: string | null; label: string } | null;
	} = $props();
	const refused = $derived(
		problem?.form === 'answer' && problem.typed.thread === `${thread.number}` ? problem : null
	);
</script>

{#snippet comments()}
	{#if origin && thread.place}
		<div class="on">
			{#if origin.href}<a href={origin.href}>{origin.label}</a>{:else}{origin.label}{/if}
			{#if thread.quote.trim()}<pre>{thread.quote}</pre>{/if}
		</div>
	{/if}
	{#each thread.comments as comment (comment.number)}
		<article id={anchorOfComment(comment.number)} aria-label="Comment of {comment.author}">
			<p class="by">
				<Who name={comment.author} size="small" />
				<a class="plain" href="/{comment.author}">{comment.author}</a>
				<a class="plain soft" href="#{anchorOfComment(comment.number)}">
					<When at={comment.made} {now} />
				</a>
			</p>
			<Prose html={comment.html} script={false} />
		</article>
	{/each}
	{#if signedIn}
		<div class="ways">
			<details open={refused !== null}>
				<summary class="btn line sm">Answer</summary>
				<Writing
					action={act('answer')}
					id="answer-{thread.number}"
					label="Your answer"
					send="Send the answer"
					hidden={{ thread: thread.number }}
					problem={refused}
				/>
			</details>
			{#if thread.resolvable}
				<form method="POST" action={act('resolve')}>
					<input type="hidden" name="thread" value={thread.number} />
					<input type="hidden" name="resolved" value={thread.resolvedBy ? 'no' : 'yes'} />
					<Button type="submit" look="quiet" size="small">
						{thread.resolvedBy ? 'Open again' : 'Resolve'}
					</Button>
				</form>
			{/if}
		</div>
	{/if}
{/snippet}

<section class={['thread', { resolved: thread.resolvedBy }]} aria-label="Thread {thread.number}">
	{#if thread.resolvedBy}
		<details class="fold" open={refused !== null}>
			<summary>
				<span>
					Resolved by {thread.resolvedBy}
					<span class="soft">
						started by {thread.comments[0]?.author}, {plural(thread.comments.length, 'comment')}
					</span>
				</span>
			</summary>
			{@render comments()}
		</details>
	{:else}
		{@render comments()}
	{/if}
</section>

<style>
	.thread {
		border: 2px solid var(--edge);
		background: var(--page);
		color: var(--text);
		font-family: var(--body);
		font-size: 1rem;
		line-height: 1.5;
		white-space: normal;
	}
	.resolved {
		border-color: var(--line);
	}
	.fold {
		border: 0;
	}
	.fold summary .soft {
		font-weight: 400;
		margin-left: var(--space-2);
	}
	.on {
		padding: var(--space-3) var(--space-4);
		background: var(--tint);
		font-size: var(--small);
		overflow-wrap: anywhere;
	}
	.on pre {
		margin: var(--space-2) 0 0;
		font-family: var(--mono);
		overflow-x: auto;
	}
	article {
		padding: var(--space-3) var(--space-4) 0;
		scroll-margin-top: var(--space-4);
	}
	article + article {
		border-top: 2px solid var(--line);
	}
	article:target .by {
		background: var(--add);
	}
	.by {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-2);
		margin: 0;
	}
	.by a:first-of-type {
		font-weight: 600;
	}
	article :global(.prose) {
		padding: var(--space-2) 0 0;
	}
	.ways {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--space-2) var(--space-3);
		padding: 0 var(--space-4) var(--space-3);
	}
	.ways summary {
		list-style: none;
		cursor: pointer;
		width: max-content;
	}
	.ways summary::-webkit-details-marker {
		display: none;
	}
	.ways details[open] {
		flex: 1 1 100%;
	}
	.ways details[open] summary {
		margin-bottom: var(--space-3);
	}
</style>
