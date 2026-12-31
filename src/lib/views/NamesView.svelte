<!-- The refs or the tags of a repository, each with the changeset it names. -->
<script lang="ts">
	import Author from '#lib/components/Author.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import Time from '#lib/components/Time.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import { shortId } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import type { NamesPage } from '#lib/server/pages.ts';

	let { page, description, now }: { page: NamesPage; description: string; now: number } = $props();
	const tags = $derived(page.kind === 'tags');
	const title = $derived(tags ? 'Tags' : 'Refs');
	const self = $derived(href({ repo: page.repo, view: page.kind }));
</script>

<svelte:head>
	<title>{title} · {page.repo} · Cubikel</title>
</svelte:head>

<RepoHeader repo={page.repo} {description} tab={page.kind} />

<h2 class="hidden">{title}</h2>
{#if page.after !== null}
	<p class="paging">
		{title} after <span class="mono">{page.after}</span>. <a href={self}>Back to the first ones</a>.
	</p>
{/if}
{#if page.rows.length === 0}
	<Empty title={tags ? 'No tag yet.' : 'No ref yet.'} />
{:else}
	<table class="table names">
		<thead>
			<tr>
				<th scope="col">Name</th>
				<th scope="col">Changeset</th>
				<th scope="col" class="when">When</th>
				<th scope="col" class="id">Id</th>
			</tr>
		</thead>
		<tbody>
			{#each page.rows as row (row.name)}
				<tr>
					<td class="name">
						<a
							class={['tag', 'plain', { main: !tags && row.name === 'main' }]}
							href={href({ repo: page.repo, view: 'tree', rev: row.rev, path: '' })}
						>
							{row.name}
						</a>
						<a
							class="history"
							href={href({ repo: page.repo, view: 'log', rev: row.rev, path: '' })}
						>
							history
						</a>
					</td>
					<td class="summary">
						{#if row.changeset}
							<a class="plain" href={href({ repo: page.repo, view: 'changeset', rev: row.id })}>
								{row.changeset.summary || '(no message)'}
							</a>
							<span class="soft"><Author of={row.changeset} /></span>
						{:else}
							<span class="soft">Not known to the repository.</span>
						{/if}
					</td>
					<td class="when soft">
						{#if row.changeset}<Time person={row.changeset.author} {now} />{/if}
					</td>
					<td class="id">
						<a class="mono plain" href={href({ repo: page.repo, view: 'changeset', rev: row.id })}>
							{shortId(row.id)}
						</a>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
{/if}
{#if page.next !== null}
	<p class="paging">
		<Button look="line" href="{self}?after={encodeURIComponent(page.next)}" rel="next">
			More {title.toLowerCase()}
		</Button>
	</p>
{/if}

<style>
	.names td {
		vertical-align: baseline;
	}
	.name .tag {
		color: inherit;
	}
	.name .tag.main {
		color: var(--plum);
	}
	.name .tag:hover {
		text-decoration: underline;
	}
	.history {
		font-size: var(--small);
		margin-left: var(--space-2);
	}
	.names .summary {
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.summary .soft {
		font-size: var(--small);
		margin-left: var(--space-2);
	}
	.when,
	.id {
		font-size: var(--small);
	}
	.paging {
		margin: var(--space-4) 0;
	}
	@media (max-width: 44rem) {
		.when,
		th.id,
		td.id {
			display: none;
		}
		.names .name {
			white-space: normal;
			overflow-wrap: anywhere;
		}
	}
</style>
