<!--
	The top of a repository's pages: its name, what it is, its picture and its views.
-->
<script lang="ts">
	import { page } from '$app/state';
	import Owner from '#lib/components/Owner.svelte';
	import Picture from '#lib/components/Picture.svelte';
	import { formatCount } from '#lib/format.ts';
	import type { MadeRepository } from '#lib/people.ts';
	import { besideOwner, href, splitPath } from '#lib/paths.ts';
	import Tabs from '#lib/ui/Tabs.svelte';

	type Tab = 'files' | 'history' | 'workspaces' | 'reviews' | 'refs' | 'tags' | 'settings' | null;

	let {
		repo,
		description = '',
		tab,
		rev = null
	}: {
		repo: string;
		description?: string;
		tab: Tab;
		/** The revision of the page, as its URL gives it; null where none applies. */
		rev?: string | null;
	} = $props();

	/** Who owns it, by the forge. */
	const owner = $derived(page.data.owner as string | null | undefined);
	/** What is known of it if it was made on the forge. */
	const made = $derived(page.data.made as MadeRepository | null | undefined);
	/** How many of its reviews are open; null for a forge without reviews. */
	const open = $derived(page.data.reviews as number | null | undefined);
	const names = $derived(splitPath(besideOwner(repo, owner)));
	const tabs = $derived([
		{
			id: 'files',
			label: 'Files',
			to: rev === null ? href({ repo, view: 'home' }) : href({ repo, view: 'tree', rev, path: '' })
		},
		{
			id: 'history',
			label: 'History',
			to: href({ repo, view: 'log', rev: rev ?? 'main', path: '' })
		},
		{ id: 'workspaces', label: 'Workspaces', to: href({ repo, view: 'workspaces' }) },
		...(typeof open === 'number'
			? [
					{
						id: 'reviews',
						label: open > 0 ? `Reviews ${formatCount(open)}` : 'Reviews',
						to: href({ repo, view: 'reviews' })
					}
				]
			: []),
		{ id: 'refs', label: 'Refs', to: href({ repo, view: 'refs' }) },
		{ id: 'tags', label: 'Tags', to: href({ repo, view: 'tags' }) },
		...(made?.changeable
			? [{ id: 'settings', label: 'Settings', to: href({ repo, view: 'settings' }) }]
			: [])
	]);
</script>

<div class="head">
	<div class="naming">
		{#if owner}<p class="owner">
				<Owner name={owner} />
				{#if made && !made.public}<span class="tag">Private</span>{/if}
			</p>{/if}
		<h1>
			<a class="plain" href={href({ repo, view: 'home' })}>
				{#each names as name, i (i)}{#if i > 0}<span class="sep">/</span>{/if}{name}{/each}
			</a>
		</h1>
		{#if description}<p class="soft">{description}</p>{/if}
	</div>
	<Picture {repo} />
</div>

<div class="views">
	<Tabs
		label="Views of {repo}"
		tabs={tabs.map((t) => ({ label: t.label, href: t.to, current: tab === t.id }))}
	/>
</div>

<style>
	.head {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 32rem);
		gap: var(--space-5);
		min-height: 8rem;
	}
	.naming {
		align-self: center;
		padding: var(--space-3) 0;
		display: grid;
		gap: var(--space-2);
	}
	h1 {
		font-size: 2.5rem;
		overflow-wrap: anywhere;
	}
	.owner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
	}
	h1 a:hover {
		color: var(--text);
	}
	.sep {
		color: var(--soft);
		padding: 0 0.15em;
	}
	.views {
		padding-top: var(--space-3);
		margin-bottom: var(--space-5);
	}
	@media (max-width: 44rem) {
		.head {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: 5rem auto;
			gap: 0;
			min-height: 0;
		}
		.head > :global(.picture) {
			order: -1;
		}
		.naming {
			padding: var(--space-4) 0 var(--space-2);
		}
	}
</style>
