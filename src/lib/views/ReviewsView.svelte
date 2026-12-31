<!-- The reviews of a repository in one state, the newest first. -->
<script lang="ts">
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import When from '#lib/components/When.svelte';
	import { formatCount, plural } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import { ROOMS, type ReviewState } from '#lib/reviews.ts';
	import type { ReviewsPage } from '#lib/server/reviews.ts';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import Segments from '#lib/ui/Segments.svelte';
	import Sign from '#lib/ui/Sign.svelte';

	let { page, description, now }: { page: ReviewsPage; description: string; now: number } =
		$props();
	const { repo } = $derived(page);
	const at = (state: ReviewState) =>
		href({ repo, view: 'reviews' }) + (state === 'open' ? '' : `?state=${state}`);
	const older = $derived(
		page.next === null
			? null
			: `${href({ repo, view: 'reviews' })}?state=${page.state}&below=${page.next}`
	);
	const names: Record<ReviewState, string> = { open: 'Open', landed: 'Landed', closed: 'Closed' };
	const states = Object.keys(names) as ReviewState[];
</script>

<svelte:head>
	<title>Reviews · {repo} · Urd forge</title>
</svelte:head>

<RepoHeader {repo} {description} tab="reviews" />

<h2 class="hidden">Reviews</h2>
<div class="bar">
	<Segments
		label="Reviews by state"
		ways={states.map((state) => ({
			label: `${names[state]} ${formatCount(page.counts[state])}`,
			href: at(state),
			current: state === page.state
		}))}
	/>
	<Button href={href({ repo, view: 'ask' })} size="small">Ask for a review</Button>
</div>

{#if page.reviews.length > 0}
	<ol class="reviews">
		{#each page.reviews as review (review.number)}
			<li>
				<Sign state={ROOMS[review.state]} />
				<div class="what">
					<a class="title plain" href={href({ repo, view: 'review', number: review.number })}>
						{review.title}
					</a>
					<p class="soft">
						{review.author}, onto {review.onto} · version {review.version} ·
						{#if review.ended !== null}
							{review.state} <When at={review.ended} {now} />
						{:else}
							asked <When at={review.made} {now} />
						{/if}
						{#if review.openThreads > 0}· {plural(review.openThreads, 'open thread')}{/if}
					</p>
				</div>
				<span class="soft">#{review.number}</span>
			</li>
		{/each}
	</ol>
{:else}
	<Empty
		title={page.first
			? `No ${page.state === 'open' ? 'open' : page.state} review`
			: 'No older review'}
	>
		{#if page.state === 'open'}
			<p>A review shows the work of a workspace to others before it lands.</p>
		{/if}
	</Empty>
{/if}
{#if !page.first || older}
	<p class="paging">
		{#if !page.first}<Button look="line" href={at(page.state)}>Back to the newest</Button>{/if}
		{#if older}<Button look="line" href={older} rel="next">Older reviews</Button>{/if}
	</p>
{/if}

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-3);
		margin-bottom: var(--space-4);
	}
	.reviews {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: var(--space-4);
		align-items: center;
		padding: var(--space-3) 0;
		border-bottom: 2px solid var(--line);
	}
	.title {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.what p {
		font-size: var(--small);
		overflow-wrap: anywhere;
	}
	.paging {
		display: flex;
		gap: var(--space-3);
		margin: var(--space-4) 0;
	}
</style>
