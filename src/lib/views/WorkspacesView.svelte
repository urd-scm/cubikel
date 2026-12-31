<!-- The workspaces of a repository: who works on what, and which have a review. -->
<script lang="ts">
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import When from '#lib/components/When.svelte';
	import { href } from '#lib/paths.ts';
	import type { WorkspacesPage } from '#lib/server/workspaces.ts';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import Sign from '#lib/ui/Sign.svelte';

	let { page, description, now }: { page: WorkspacesPage; description: string; now: number } =
		$props();
	const { repo } = $derived(page);
	const self = $derived(href({ repo, view: 'workspaces' }));
</script>

<svelte:head>
	<title>Workspaces · {repo} · Cubikel</title>
</svelte:head>

<RepoHeader {repo} {description} tab="workspaces" />

<h2 class="hidden">Workspaces</h2>
{#if page.workspaces.length > 0}
	<p class="soft">
		Where people and their agents work before it lands,
		{page.byTime ? 'the latest to change first.' : 'by name.'}
	</p>
	<ol>
		{#each page.workspaces as w (w.name)}
			<li>
				<Sign state={w.review !== null ? 'person' : w.worked ? 'working' : 'planned'} />
				<div>
					<a class="title plain" href={href({ repo, view: 'workspace', name: w.name })}>{w.name}</a>
					<p class="soft">
						{w.owner ?? 'of no one'}{#if w.onto}, onto {w.onto}{/if}
						{#if !w.worked}· no change yet{/if}
						{#if w.moved !== null}· changed <When at={w.moved} {now} />{/if}
					</p>
				</div>
				{#if w.review !== null}
					<a href={href({ repo, view: 'review', number: w.review })}>Review #{w.review}</a>
				{/if}
			</li>
		{/each}
	</ol>
{:else}
	<Empty title={page.after === null ? 'No workspace' : 'No more workspaces'}>
		<p>
			<code>urd clone</code> makes one: a place of your own to work in, that others can see here.
		</p>
	</Empty>
{/if}
{#if page.after !== null || page.next !== null}
	<p class="paging">
		{#if page.after !== null}<Button look="line" href={self}>Back to the first</Button>{/if}
		{#if page.next !== null}
			<Button look="line" href="{self}?after={encodeURIComponent(page.next)}" rel="next">
				More workspaces
			</Button>
		{/if}
	</p>
{/if}

<style>
	ol {
		list-style: none;
		margin: var(--space-3) 0 0;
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
	li p {
		font-size: var(--small);
		overflow-wrap: anywhere;
	}
	.paging {
		display: flex;
		gap: var(--space-3);
		margin: var(--space-4) 0;
	}
</style>
