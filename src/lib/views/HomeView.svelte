<!-- A repository's home: its root and README, beside its latest changes, workspaces, contributors, refs and tags. -->
<script lang="ts">
	import { page as shown } from '$app/state';
	import AtBar from '#lib/components/AtBar.svelte';
	import ContributorList from '#lib/components/ContributorList.svelte';
	import Languages from '#lib/components/Languages.svelte';
	import Listing from '#lib/components/Listing.svelte';
	import Rail from '#lib/components/Rail.svelte';
	import Readme from '#lib/components/Readme.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import When from '#lib/components/When.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import { formatCount, shortId } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import type { MadeRepository, Person } from '#lib/people.ts';
	import type { HomePage } from '#lib/server/pages.ts';

	let { page, description, now }: { page: HomePage; description: string; now: number } = $props();
	const made = $derived(shown.data.made as MadeRepository | null | undefined);
	const user = $derived((shown.data.account as Person | null)?.name);
</script>

<svelte:head>
	<title>{page.repo} · Cubikel</title>
</svelte:head>

{#if page.empty}
	<RepoHeader repo={page.repo} {description} tab="files" />
	<Empty title="No history yet">
		<p class="soft">
			This repository holds no changeset and no ref. Its files will show here once one is published
			to it.
		</p>
	</Empty>
	{#if made?.changeable}
		<section class="start">
			<h2>Publish a project here</h2>
			<p>In the project's folder, with an SSH key the Urd server knows you by:</p>
			<pre>urd init
urd commit -m "First version"
urd remote add origin {page.url}
urd login origin --user {user}
urd publish</pre>
			<p class="soft">A history of git comes along: <code>urd help import</code> says how.</p>
		</section>
	{/if}
{:else}
	<RepoHeader repo={page.repo} {description} tab="files" rev={page.at.rev} />
	<AtBar
		repo={page.repo}
		names={page.names}
		view="tree"
		at={page.at}
		{now}
		permalink={href({ repo: page.repo, view: 'tree', rev: page.at.changeset.rev, path: '' })}
	/>
	<div class="columns">
		<div class="content">
			<Listing repo={page.repo} rev={page.at.rev} path="" entries={page.entries} />
			{#if page.more}
				<p class="more">
					<a
						href="{href({
							repo: page.repo,
							view: 'tree',
							rev: page.at.rev,
							path: ''
						})}?after={encodeURIComponent(page.entries[page.entries.length - 1]?.name ?? '')}"
					>
						More entries
					</a>
				</p>
			{/if}
			{#if page.readme}
				<Readme
					readme={page.readme}
					link={href({ repo: page.repo, view: 'blob', rev: page.at.rev, path: page.readme.path })}
				/>
			{/if}
		</div>
		<aside>
			{#if page.languages && page.languages.length > 0}
				<section aria-labelledby="languages">
					<h2 id="languages">Languages</h2>
					{#if page.languages === 'counting'}
						<p class="soft">Being counted. Reload the page in a moment to see them.</p>
					{:else}
						<Languages languages={page.languages} />
					{/if}
				</section>
			{/if}
			<section aria-labelledby="latest">
				<h2 id="latest">
					Latest changes on <span class={['tag', { main: page.at.rev === 'main' }]}>
						{page.at.rev}
					</span>
				</h2>
				<Rail
					repo={page.repo}
					changesets={page.history}
					{now}
					compact
					continues={page.historyMore}
				/>
				<p class="all">
					<Button
						look="line"
						size="small"
						href={href({ repo: page.repo, view: 'log', rev: page.at.rev, path: '' })}
					>
						All history
					</Button>
				</p>
			</section>
			{#if page.workspaces.count > 0}
				<section aria-labelledby="workspaces">
					<h2 id="workspaces">
						Workspaces <span class="number">
							({formatCount(page.workspaces.count)}{page.workspaces.more ? '+' : ''})
						</span>
					</h2>
					<ul class="names">
						{#each page.workspaces.latest as { name, owner, moved } (name)}
							<li>
								<div class="workspace">
									<a class="plain" href={href({ repo: page.repo, view: 'workspace', name })}>
										{name}
									</a>
									<p class="soft">
										{owner ?? 'of no one'}{#if moved !== null}, changed <When
												at={moved}
												{now}
											/>{/if}
									</p>
								</div>
							</li>
						{/each}
					</ul>
					<p class="all">
						<Button look="line" size="small" href={href({ repo: page.repo, view: 'workspaces' })}>
							All workspaces
						</Button>
					</p>
				</section>
			{/if}
			{#if page.contributors !== null}
				<section aria-labelledby="contributors">
					<h2 id="contributors">
						Contributors {#if page.contributors !== 'counting'}<span class="number">
								({formatCount(page.contributors.count)})
							</span>{/if}
					</h2>
					{#if page.contributors === 'counting'}
						<p class="soft">Being counted. Reload the page in a moment to see them.</p>
					{:else}
						<ContributorList of={page.contributors.shown} />
						<p class="all">
							<Button
								look="line"
								size="small"
								href={href({ repo: page.repo, view: 'contributors' })}
							>
								All contributors
							</Button>
						</p>
					{/if}
				</section>
			{/if}
			<section aria-labelledby="refs">
				<h2 id="refs">Refs</h2>
				<ul class="names">
					{#each page.refs as ref (ref.name)}
						<li>
							<a
								class={['tag', 'plain', { main: ref.name === 'main' }]}
								href={href({ repo: page.repo, view: 'tree', rev: ref.rev, path: '' })}
							>
								{ref.name}
							</a>
							<a
								class="id mono plain"
								href={href({ repo: page.repo, view: 'changeset', rev: ref.id })}
							>
								{shortId(ref.id)}
							</a>
						</li>
					{/each}
				</ul>
				{#if page.refsMore}<p class="all">
						<a href={href({ repo: page.repo, view: 'refs' })}>All refs</a>
					</p>{/if}
			</section>
			{#if page.tags.length > 0}
				<section aria-labelledby="tags">
					<h2 id="tags">Tags</h2>
					<ul class="names">
						{#each page.tags as tag (tag.name)}
							<li>
								<a
									class="tag plain"
									href={href({
										repo: page.repo,
										view: 'tree',
										rev: tag.rev,
										path: ''
									})}
								>
									{tag.name}
								</a>
								<a
									class="id mono plain"
									href={href({ repo: page.repo, view: 'changeset', rev: tag.id })}
								>
									{shortId(tag.id)}
								</a>
							</li>
						{/each}
					</ul>
					{#if page.tagsMore}<p class="all">
							<a href={href({ repo: page.repo, view: 'tags' })}>All tags</a>
						</p>{/if}
				</section>
			{/if}
		</aside>
	</div>
{/if}

<style>
	.start {
		display: grid;
		gap: var(--space-3);
		max-width: 46rem;
		margin: var(--space-6) auto 0;
	}
	.start pre {
		font-family: var(--mono);
		font-size: 0.9rem;
		margin: 0;
		padding: var(--space-4);
		background: var(--tint);
		overflow-x: auto;
		line-height: 1.7;
	}
	.columns {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 21rem;
		gap: var(--space-6);
		align-items: start;
	}
	aside section + section {
		margin-top: var(--space-6);
	}
	h2 {
		font-size: 1.3rem;
		margin-bottom: var(--space-3);
	}
	h2 .tag {
		vertical-align: 0.1em;
	}
	.names {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.names li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-2) 0;
		border-bottom: 2px solid var(--line);
	}
	.names .tag {
		color: inherit;
		overflow-wrap: anywhere;
	}
	.names .tag.main {
		color: var(--plum);
	}
	.names .tag:hover {
		text-decoration: underline;
	}
	.workspace a {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.workspace p {
		font-size: var(--small);
	}
	/* In the letters of titles a 5 could be an S. */
	.number {
		font-family: var(--body);
	}
	.id {
		color: var(--soft);
	}
	.all,
	.more {
		margin-top: var(--space-3);
	}
	@media (max-width: 60rem) {
		.columns {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
