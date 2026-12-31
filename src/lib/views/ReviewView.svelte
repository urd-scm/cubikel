<!-- A review: what its author says of it, its changes, and their diff, at one version. -->
<script lang="ts">
	import CopyScript from '#lib/components/CopyScript.svelte';
	import Diff from '#lib/components/Diff.svelte';
	import Prose from '#lib/components/Prose.svelte';
	import Rail from '#lib/components/Rail.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import Thread from '#lib/components/Thread.svelte';
	import ToLand from '#lib/components/ToLand.svelte';
	import When from '#lib/components/When.svelte';
	import Writing from '#lib/components/Writing.svelte';
	import { plural } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import { ROOMS } from '#lib/reviews.ts';
	import type { Problem } from '#lib/server/accounts.ts';
	import type { ReviewPage } from '#lib/server/reviews.ts';
	import { anchorOfComment, type ThreadView } from '#lib/threads.ts';
	import Button from '#lib/ui/Button.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import Sign from '#lib/ui/Sign.svelte';

	let {
		page,
		description,
		now,
		problem
	}: { page: ReviewPage; description: string; now: number; problem: Problem | null } = $props();
	const { repo, review } = $derived(page);
	const self = $derived(href({ repo, view: 'review', number: review.number }));
	const latest = $derived(page.shown === review.version);
	const at = (version: number) =>
		version === review.version ? self : `${self}?version=${version}`;
	const count = $derived(
		page.more ? `more than ${page.changes.length} changes` : plural(page.changes.length, 'change')
	);

	/** What keeps the version and the files a form or a link is used from. */
	const kept = $derived.by(() => {
		const after = page.diff.after === null ? '' : `&after=${encodeURIComponent(page.diff.after)}`;
		return `version=${page.shown}${after}`;
	});
	const writing = $derived(
		page.writing ? `&in=${encodeURIComponent(page.writing.anchor)}&on=${page.writing.line}` : ''
	);
	const act = (action: string) => `?/${action}&${kept}${action === 'comment' ? writing : ''}`;

	/** The threads that show under their lines and wait, in the order of the page. */
	const waiting = $derived(
		page.diff.files.flatMap((file) =>
			Object.values(page.placed[file.anchor] ?? {})
				.flat()
				.filter((thread) => thread.resolvedBy === null)
				.sort((a, b) => (a.place?.line ?? 0) - (b.place?.line ?? 0))
		)
	);
	/** Of a thread that isn't under its line here: what it is on, and where that shows. */
	function origin({ place, number }: ThreadView) {
		if (!place) return null;
		const line = `${place.path}, line ${place.line}${place.before ? ' before the change' : ''}`;
		if (place.version === page.shown) return { href: null, label: line };
		return {
			href: `${self}?version=${place.version}#${anchorOfComment(number)}`,
			label: `${line}, on version ${place.version}`
		};
	}
	// A refusal shown by the form it is about isn't said twice.
	const toLand = $derived(
		problem !== null && ['approve', 'withdraw', 'land'].includes(problem.form) ? problem : null
	);
	const said = $derived(
		problem !== null &&
			(['answer', 'comment'].includes(problem.form) || (toLand !== null && page.landing !== null))
	);
	const refused = $derived(
		problem?.form === 'comment' && problem.typed.line === '' ? problem : null
	);
</script>

<svelte:head>
	<title>{review.title} · Review {review.number} of {repo} · Cubikel</title>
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
			<span class="soft">
				Workspace
				<a href={href({ repo, view: 'workspace', name: review.workspace })}>{review.workspace}</a>.
			</span>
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

{#if problem && !said}<p class="problem" role="alert">{problem.message}</p>{/if}
{#if !latest}
	<p class="older">
		This is version {page.shown}. The work changed since:
		<a href={self}>see version {review.version}</a>.
	</p>
{/if}

{#if page.message}<div class="message"><Prose html={page.message} script={false} /></div>{/if}
<CopyScript />

{#if page.landing}
	<ToLand
		{repo}
		onto={review.onto}
		landing={page.landing}
		openThreads={review.openThreads}
		{now}
		problem={toLand}
	/>
{/if}

<section aria-labelledby="changes">
	<h3 id="changes">Changes</h3>
	{#if page.changes.length > 0}
		<Rail {repo} changesets={page.changes} {now} continues={page.more} />
	{:else}
		<p class="soft">Nothing is left that {review.onto} doesn't have.</p>
	{/if}
</section>

<section class="discussion" aria-labelledby="discussion">
	<h3 id="discussion">Discussion</h3>
	{#if waiting.length > 0}
		<p>
			{plural(waiting.length, 'open thread')} on the lines below:
			{#each waiting as thread, i (thread.number)}
				<a href="#{anchorOfComment(thread.number)}">
					{thread.place?.path}:{thread.place?.line}
				</a>{i < waiting.length - 1 ? ', ' : ''}
			{/each}
		</p>
	{/if}
	{#each page.others as thread (thread.number)}
		<Thread {thread} {now} {act} {problem} signedIn={page.signedIn} origin={origin(thread)} />
	{/each}
	{#if page.signedIn}
		<p class="soft">To comment on a line, click its number in the changes below.</p>
		<details open={refused !== null}>
			<summary class="btn line sm">Comment on the whole review</summary>
			<Writing
				action={act('comment')}
				id="comment"
				label="Your comment"
				send="Comment"
				problem={refused}
			/>
		</details>
	{:else}
		<p>
			<a href="/~sign-in?back={encodeURIComponent(self)}">Sign in</a> to comment.
		</p>
	{/if}
</section>

<Diff
	{repo}
	changeset={page.head}
	diff={page.diff}
	self={at(page.shown)}
	talk={{
		placed: page.placed,
		now,
		signedIn: page.signedIn,
		act,
		write: (anchor, line) => `?${kept}&in=${anchor}&on=${line}#writing`,
		writing: page.writing,
		version: page.shown,
		self: `?${kept}`,
		problem
	}}
>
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
	.discussion {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-4);
		max-width: 52rem;
		margin: var(--space-5) 0 var(--space-6);
	}
	.discussion h3,
	.discussion p {
		margin: 0;
	}
	summary {
		list-style: none;
		cursor: pointer;
		width: max-content;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	details[open] summary {
		margin-bottom: var(--space-3);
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
