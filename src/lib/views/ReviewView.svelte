<!-- A review: what its author says of it, its changes, and their diff, at one version. -->
<script lang="ts">
	import Diff from '#lib/components/Diff.svelte';
	import Prose from '#lib/components/Prose.svelte';
	import Rail from '#lib/components/Rail.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import When from '#lib/components/When.svelte';
	import { plural } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import { ROOMS } from '#lib/reviews.ts';
	import type { ReviewPage } from '#lib/server/reviews.ts';
	import Button from '#lib/ui/Button.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import Sign from '#lib/ui/Sign.svelte';

	let {
		page,
		description,
		now,
		problem
	}: { page: ReviewPage; description: string; now: number; problem: string | null } = $props();
	const { repo, review } = $derived(page);
	const self = $derived(href({ repo, view: 'review', number: review.number }));
	const latest = $derived(page.shown === review.version);
	const at = (version: number) =>
		version === review.version ? self : `${self}?version=${version}`;
	const count = $derived(
		page.more ? `more than ${page.changes.length} changes` : plural(page.changes.length, 'change')
	);
</script>

<svelte:head>
	<title>{review.title} · Review {review.number} of {repo} · Urd forge</title>
</svelte:head>

<RepoHeader {repo} {description} tab="reviews" />

<header>
	<Sign state={ROOMS[review.state]} label={review.state} />
	<div class="naming">
		<h2>{review.title} <span class="soft number">#{review.number}</span></h2>
		<p>
			{#if review.state === 'open'}
				<a href="/{review.author}">{review.author}</a> asks to land {count} onto {review.onto},
				<When at={review.made} {now} />.
			{:else if review.state === 'landed'}
				{count} of <a href="/{review.author}">{review.author}</a> landed onto {review.onto}
				{#if review.ended !== null}<When at={review.ended} {now} />{/if}.
			{:else}
				Closed {#if review.endedBy}by <a href="/{review.endedBy}">{review.endedBy}</a>{/if}
				{#if review.ended !== null}<When at={review.ended} {now} />{/if}{#if !review.endedBy}, when
					its workspace was deleted{/if}. <a href="/{review.author}">{review.author}</a> had asked for
				it.
			{/if}
			<span class="soft">Workspace {review.workspace}.</span>
		</p>
	</div>
	{#if page.versions.length > 1}
		<Menu id="versions" name="Version" label="Version {page.shown}" short end>
			{#each page.versions as version (version.number)}
				<a
					href={at(version.number)}
					aria-current={version.number === page.shown ? 'page' : undefined}
				>
					Version {version.number}
					<span class="soft"><When at={version.made} {now} /></span>
				</a>
			{/each}
		</Menu>
	{/if}
</header>

{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
{#if !latest}
	<p class="older">
		This is version {page.shown}. The work changed since:
		<a href={self}>see version {review.version}</a>.
	</p>
{/if}

{#if page.message}<div class="message"><Prose html={page.message} /></div>{/if}

<section aria-labelledby="changes">
	<h3 id="changes">Changes</h3>
	{#if page.changes.length > 0}
		<Rail {repo} changesets={page.changes} {now} continues={page.more} />
	{:else}
		<p class="soft">Nothing is left that {review.onto} doesn't have.</p>
	{/if}
</section>

<Diff {repo} changeset={page.head} diff={page.diff} self={at(page.shown)}>
	All changes together
</Diff>

{#if page.closable}
	<form class="close" method="POST" action="?/close">
		<Button type="submit" look="line">Close without landing</Button>
	</form>
{/if}

<style>
	header {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: var(--space-4);
		align-items: center;
		margin-bottom: var(--space-5);
	}
	h2 {
		font-size: 1.9rem;
		overflow-wrap: anywhere;
	}
	/* In the letters of titles a 5 could be an S. */
	.number {
		font-family: var(--body);
	}
	h3 {
		font-size: 1.5rem;
		margin-bottom: var(--space-3);
	}
	.message {
		border: 2px solid var(--line);
		margin-bottom: var(--space-5);
	}
	.message :global(.prose > :last-child) {
		margin-bottom: 0;
	}
	.older {
		background: var(--tint);
		padding: var(--space-3) var(--space-4);
		margin-bottom: var(--space-5);
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
		margin-bottom: var(--space-4);
	}
	.close {
		margin-top: var(--space-6);
	}
	@media (max-width: 40rem) {
		header {
			grid-template-columns: auto minmax(0, 1fr);
		}
		header > :global(.menus) {
			grid-column: 1 / -1;
		}
	}
</style>
