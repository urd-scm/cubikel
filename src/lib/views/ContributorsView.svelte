<!-- Everyone who made changes of a repository, and the agents that worked for them. -->
<script lang="ts">
	import ContributorList from '#lib/components/ContributorList.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import { formatCount } from '#lib/format.ts';
	import type { ContributorsPage } from '#lib/server/pages.ts';
	import Empty from '#lib/ui/Empty.svelte';

	let { page, description }: { page: ContributorsPage; description: string } = $props();
	const { repo, contributors } = $derived(page);
</script>

<svelte:head>
	<title>Contributors · {repo} · Cubikel</title>
</svelte:head>

<RepoHeader {repo} {description} tab={null} />

{#if contributors === 'counting'}
	<Empty title="Being counted">
		<p>The history of this repository is long. Reload the page in a moment.</p>
	</Empty>
{:else if contributors === null}
	<Empty title="Not known">
		<p>The contributors of this repository can't be counted now.</p>
	</Empty>
{:else}
	<p class="soft">
		Who made the changes on {page.rev}. One made with an agent counts for its author and for the
		agent.
	</p>
	<div class="columns">
		<section aria-labelledby="people">
			<h2 id="people">
				People <span class="number">({formatCount(contributors.people.length)})</span>
			</h2>
			<ContributorList of={contributors.people} />
		</section>
		<section aria-labelledby="agents">
			<h2 id="agents">
				Agents <span class="number">({formatCount(contributors.agents.length)})</span>
			</h2>
			{#if contributors.agents.length > 0}
				<ContributorList of={contributors.agents} />
			{:else}
				<p class="soft">No change says an agent made it.</p>
			{/if}
		</section>
	</div>
{/if}

<style>
	.columns {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(20rem, 100%), 1fr));
		gap: var(--space-6);
		align-items: start;
		margin-top: var(--space-5);
	}
	h2 {
		font-size: 1.3rem;
		margin-bottom: var(--space-3);
	}
	/* In the letters of titles a 5 could be an S. */
	.number {
		font-family: var(--body);
	}
</style>
