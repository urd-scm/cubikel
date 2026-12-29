<!--
	The top of a repository's pages: its name, what it is, its picture, its views, and the revision
	picker, which takes a ref, a tag, the start of an id or git#id.
-->
<script lang="ts">
	import Picture from '#lib/components/Picture.svelte';
	import { href, splitPath } from '#lib/paths.ts';
	import Button from '#lib/ui/Button.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';

	type Tab = 'files' | 'history' | 'refs' | 'tags' | null;

	let {
		repo,
		description = '',
		tab,
		rev = null,
		view = 'tree',
		path = ''
	}: {
		repo: string;
		description?: string;
		tab: Tab;
		/** The revision of the page, as its URL gives it; null where none applies. */
		rev?: string | null;
		/** The view the picker sends to. */
		view?: 'tree' | 'blob' | 'log' | 'changeset';
		path?: string;
	} = $props();

	const names = $derived(splitPath(repo));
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
		{ id: 'refs', label: 'Refs', to: href({ repo, view: 'refs' }) },
		{ id: 'tags', label: 'Tags', to: href({ repo, view: 'tags' }) }
	]);
</script>

<div class="head">
	<div class="naming">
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
	<form class="picker" method="GET" action={href({ repo, view: 'go' })} role="search">
		<label for="rev">Revision</label>
		<span class="field">
			<input
				id="rev"
				name="rev"
				value={rev ?? ''}
				placeholder="main, v1.0, 3f2a91, git#1a2b"
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
				required
			/>
		</span>
		<input type="hidden" name="view" value={view} />
		{#if path !== ''}<input type="hidden" name="path" value={path} />{/if}
		<Button type="submit" look="line" size="small">Go</Button>
	</form>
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
	h1 a:hover {
		color: var(--text);
	}
	.sep {
		color: var(--soft);
		padding: 0 0.15em;
	}
	/* The line under the tabs goes on under the picker, and the open tab stands on it. */
	.views {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: 0 var(--space-4);
		padding-top: var(--space-3);
		margin-bottom: var(--space-5);
		background: linear-gradient(var(--edge) 0 0) bottom / 100% 4px no-repeat;
	}
	.picker {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding-bottom: var(--space-3);
		font-size: var(--small);
	}
	.picker label {
		color: var(--soft);
	}
	.picker .field {
		min-height: 2rem;
		width: 17rem;
		padding: 0 var(--space-3);
	}
	.picker .field input {
		padding: 0.2rem 0;
		font-family: var(--mono);
		font-size: 0.85rem;
	}
	@media (max-width: 60rem) {
		.views {
			flex-direction: column-reverse;
			align-items: stretch;
		}
		.picker .field {
			flex: 1;
			width: auto;
			min-width: 0;
		}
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
