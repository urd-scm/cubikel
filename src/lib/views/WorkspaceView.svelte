<!-- A workspace: whose it is, its changes, and what they change together. -->
<script lang="ts">
	import Diff from '#lib/components/Diff.svelte';
	import Rail from '#lib/components/Rail.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import When from '#lib/components/When.svelte';
	import { plural } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import type { WorkspacePage } from '#lib/server/workspaces.ts';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import Sign from '#lib/ui/Sign.svelte';

	let { page, description, now }: { page: WorkspacePage; description: string; now: number } =
		$props();
	const { repo, workspace, changes } = $derived(page);
</script>

<svelte:head>
	<title>{workspace.name} · Workspaces of {repo} · Cubikel</title>
</svelte:head>

<RepoHeader {repo} {description} tab="workspaces" />

<header>
	<Sign state={workspace.review !== null ? 'person' : changes.length > 0 ? 'working' : 'planned'} />
	<div>
		<h2>{workspace.name}</h2>
		<p>
			{#if workspace.owner}<a href="/{workspace.owner}">{workspace.owner}</a>'s workspace{:else}A
				workspace of no one{/if}, onto {workspace.onto}{#if workspace.moved !== null}, changed
				<When at={workspace.moved} {now} />{/if}.
		</p>
	</div>
	<div class="do">
		<Button look="line" href={href({ repo, view: 'tree', rev: page.head, path: '' })}>Files</Button>
		{#if workspace.review !== null}
			<Button href={href({ repo, view: 'review', number: workspace.review })}>
				Review #{workspace.review}
			</Button>
		{:else if page.askable}
			<Button href="{href({ repo, view: 'ask' })}?workspace={encodeURIComponent(workspace.name)}">
				Ask for a review
			</Button>
		{/if}
	</div>
</header>

{#if page.diff}
	<h3>{page.more ? `The latest ${changes.length} changes` : plural(changes.length, 'change')}</h3>
	<Rail {repo} changesets={changes} {now} continues={page.more} />
	<Diff
		{repo}
		changeset={page.head}
		diff={page.diff}
		self={href({ repo, view: 'workspace', name: workspace.name })}
	>
		All changes together
	</Diff>
{:else}
	<Empty title="Nothing of its own">
		<p>It has no change that {workspace.onto} doesn't have.</p>
	</Empty>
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
	h3 {
		font-size: 1.5rem;
		margin-bottom: var(--space-3);
	}
	.do {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}
	@media (max-width: 40rem) {
		header {
			grid-template-columns: auto minmax(0, 1fr);
		}
		.do {
			grid-column: 1 / -1;
		}
	}
</style>
