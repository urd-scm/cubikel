<script lang="ts">
	import { shortId } from '#lib/format.ts';
	import { besideOwner, href, splitPath } from '#lib/paths.ts';
	import Owner from '#lib/components/Owner.svelte';
	import Picture from '#lib/components/Picture.svelte';
	import Time from '#lib/components/Time.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Sign from '#lib/ui/Sign.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const now = Date.now() / 1000;
</script>

<svelte:head>
	<title>Repositories · Cubikel</title>
	<meta name="description" content="Repositories served by Urd: files, history and changesets." />
</svelte:head>

<div class="top">
	<h1>Repositories</h1>
	{#if data.makes}<Button size="small" href="/~new-repository">New repository</Button>{/if}
</div>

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
		<li class="none soft">There is no repository here yet.</li>
	{/each}
</ul>
{#if data.next !== null}
	<p class="more">
		<Button look="line" href="/?after={encodeURIComponent(data.next)}" rel="next">
			More repositories
		</Button>
	</p>
{/if}

<style>
	.top {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-3) var(--space-5);
		margin: var(--space-4) 0 var(--space-5);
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
		li {
			grid-template-columns: minmax(0, 1fr);
		}
		li > :global(.picture) {
			height: 5rem;
			min-height: 0;
		}
	}
</style>
