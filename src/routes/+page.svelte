<script lang="ts">
	import { shortId } from '#lib/format.ts';
	import { besideOwner, href, splitPath } from '#lib/paths.ts';
	import Owner from '#lib/components/Owner.svelte';
	import Picture from '#lib/components/Picture.svelte';
	import Time from '#lib/components/Time.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import Sign from '#lib/ui/Sign.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const now = Date.now() / 1000;
	const more = $derived(
		(data.query && `q=${encodeURIComponent(data.query)}&`) +
			`after=${encodeURIComponent(data.next ?? '')}`
	);
</script>

<svelte:head>
	<title>Repositories · Cubikel</title>
	<meta name="description" content="Repositories served by Urd: files, history and changesets." />
</svelte:head>

<div class="top">
	<!-- Our own drawing, with nothing in it of what was searched for. -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	<div class="town" aria-hidden="true">{@html data.town}</div>
	<form class="search" role="search" action="/">
		<label class="field">
			<Icon name="find" />
			<span class="hidden">Find a repository</span>
			<input
				type="search"
				name="q"
				value={data.query}
				placeholder="Find a repository"
				maxlength={100}
				autocapitalize="none"
				spellcheck="false"
			/>
		</label>
		<Button type="submit">Search</Button>
	</form>
</div>

<h1>Repositories</h1>
{#if data.query}
	<p class="found">With “{data.query}”. <a href="/">Show them all</a></p>
{/if}

<!-- Each repository is an item that can, later, hold the products found inside it. -->
<ul class="repos">
	{#each data.repositories as repo (repo.name)}
		{const names = $derived(splitPath(besideOwner(repo.name, repo.owner)))}
		<li>
			<Picture repo={repo.name} />
			<div class="what">
				<h2>
					<a class="plain" href={href({ repo: repo.name, view: 'home' })}>
						{#each names as name, i (i)}{#if i > 0}<span class="sep">/</span>{/if}{name}{/each}
					</a>
				</h2>
				{#if repo.owner}
					<p class="owner">
						<Owner name={repo.owner} />
						{#if repo.private}<span class="tag">Private</span>{/if}
					</p>
				{/if}
				{#if repo.description}<p class="soft">{repo.description}</p>{/if}
			</div>
			<div class="latest">
				{#if repo.problem}
					<p class="problem"><Sign state="failed" size="small" />{repo.problem}</p>
				{:else if repo.changeset}
					<a
						class="summary plain"
						href={href({ repo: repo.name, view: 'changeset', rev: repo.changeset.id })}
					>
						{repo.changeset.summary || '(no message)'}
					</a>
					<p class="meta">
						<span class={['tag', { main: repo.rev === 'main' }]}>{repo.rev}</span>
						<span>{repo.changeset.author.name}</span>
						<Time person={repo.changeset.author} {now} />
						<span class="mono">{shortId(repo.changeset.id)}</span>
					</p>
				{:else}
					<p class="meta">No history yet.</p>
				{/if}
			</div>
		</li>
	{:else}
		<li class="none soft">
			{data.query
				? 'No repository has these words in its name or its description.'
				: 'There is no repository here yet.'}
		</li>
	{/each}
</ul>
{#if data.next !== null}
	<p class="more">
		<Button look="line" href="/?{more}" rel="next">More repositories</Button>
	</p>
{/if}

<style>
	h1 {
		margin: var(--space-6) 0 var(--space-5);
	}
	.found {
		margin: calc(var(--space-3) * -1) 0 var(--space-5);
		overflow-wrap: anywhere;
	}
	/* The town goes from one side of the window to the other, and the bar stands on its edge. */
	.top {
		--town: 15rem;
		--bar: 3.25rem;
		--around: 1.25rem;
		--corner: 1.65rem;
		margin-top: calc(var(--space-5) * -1);
		padding-top: calc(var(--town) - var(--bar) / 2);
	}
	.town {
		position: absolute;
		left: 0;
		right: 0;
		height: var(--town);
		margin-top: calc(var(--bar) / 2 - var(--town));
		background: var(--main);
		overflow: hidden;
	}
	.town :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
	}
	.search {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 0.5rem;
		max-width: 44rem;
		margin: 0 auto;
	}
	/* What sets it apart from the town has the corners of a room. */
	.search::before {
		content: '';
		position: absolute;
		inset: calc(var(--around) * -1);
		background: var(--page);
		clip-path: polygon(
			0 var(--corner),
			var(--corner) 0,
			calc(100% - var(--corner)) 0,
			100% var(--corner),
			100% 100%,
			0 100%
		);
	}
	.search > :global(*) {
		position: relative;
	}
	.search .field,
	.search > :global(.btn) {
		min-height: var(--bar);
	}
	.search .field {
		--b: 3px;
	}
	.owner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
	}
	.more {
		margin-top: var(--space-5);
	}
	li.none {
		grid-template-columns: minmax(0, 1fr);
	}
	.repos {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 2px solid var(--line);
	}
	li {
		display: grid;
		grid-template-columns: 14rem minmax(0, 1fr) minmax(0, 1.2fr);
		gap: var(--space-3) var(--space-5);
		align-items: center;
		padding: var(--space-4) 0;
		border-bottom: 2px solid var(--line);
	}
	li > :global(.picture) {
		height: 7rem;
	}
	h2 {
		overflow-wrap: anywhere;
	}
	h2 a:hover {
		color: var(--text);
	}
	.sep {
		color: var(--soft);
		padding: 0 0.12em;
	}
	.what p {
		margin-top: var(--space-1);
	}
	.what,
	.latest {
		min-width: 0;
	}
	.summary {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-3);
		margin-top: var(--space-1);
		font-size: var(--small);
		color: var(--soft);
	}
	.problem {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		color: var(--bad);
	}
	@media (max-width: 60rem) {
		li {
			grid-template-columns: 11rem minmax(0, 1fr);
		}
		li > :global(.picture) {
			grid-row: span 2;
			height: 100%;
			min-height: 7rem;
		}
	}
	@media (max-width: 40rem) {
		.top {
			--town: 10rem;
			--around: 0.75rem;
			--corner: 1rem;
		}
		li {
			grid-template-columns: minmax(0, 1fr);
		}
		li > :global(.picture) {
			height: 5rem;
			min-height: 0;
		}
	}
</style>
