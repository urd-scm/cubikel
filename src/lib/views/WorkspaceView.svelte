<!-- A workspace: whose it is, its changes, and what they change together. -->
<script lang="ts">
	import Attachments from '#lib/components/Attachments.svelte';
	import CopyScript from '#lib/components/CopyScript.svelte';
	import Diff from '#lib/components/Diff.svelte';
	import Rail from '#lib/components/Rail.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import When from '#lib/components/When.svelte';
	import { plural } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import type { Problem } from '#lib/server/accounts.ts';
	import type { WorkspacePage } from '#lib/server/workspaces.ts';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';
	import Sign from '#lib/ui/Sign.svelte';

	let {
		page,
		description,
		now,
		problem
	}: { page: WorkspacePage; description: string; now: number; problem: Problem | null } = $props();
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

<Attachments attachments={page.attachments} {now} open />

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

{#if page.mine}
	<details class="end" open={problem !== null}>
		<summary class="btn line">Delete this workspace</summary>
		<form method="POST" action="?/delete">
			<input type="hidden" name="version" value={page.version} />
			{#if problem}<p class="problem" role="alert">{problem.message}</p>{/if}
			<p>
				{#if changes.length > 0}
					What it holds is not on {workspace.onto}: {page.more
						? 'its changes stay'
						: changes.length === 1
							? 'its change stays'
							: `its ${changes.length} changes stay`} in the repository, but nothing leads there anymore.
				{:else}
					It holds no change that {workspace.onto} doesn't have.
				{/if}
				{#if workspace.review !== null}Review #{workspace.review} closes.{/if}
				{#if page.attachments.length > 0}
					What is attached to it is deleted: {page.attachments.map((of) => of.name).join(', ')}.
				{/if}
			</p>
			<Button type="submit" look="stop">Delete {workspace.name}</Button>
		</form>
	</details>
{/if}
{#if page.attachments.length > 0}<CopyScript />{/if}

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
	.end {
		margin-top: var(--space-6);
	}
	.end summary {
		width: max-content;
	}
	.end summary::-webkit-details-marker {
		display: none;
	}
	.end form {
		display: grid;
		justify-items: start;
		gap: var(--space-3);
		margin-top: var(--space-4);
		max-width: 46rem;
		overflow-wrap: anywhere;
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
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
