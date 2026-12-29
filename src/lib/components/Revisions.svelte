<!--
	The revision of a page, as a button that opens a menu: a field that takes a ref, a tag, the
	start of an id or git#id, then the first refs and tags. Each leads to the same view, at the
	same path. The menu needs no script.
-->
<script lang="ts">
	import { href, type Location } from '#lib/paths.ts';
	import { namesRevision, revisionLabel, type Names } from '#lib/revisions.ts';
	import Button from '#lib/ui/Button.svelte';
	import Menu from '#lib/ui/Menu.svelte';

	let {
		repo,
		rev,
		view,
		path = '',
		names
	}: {
		repo: string;
		rev: string;
		/** The view the menu's choices open. */
		view: 'tree' | 'blob' | 'log';
		path?: string;
		names: Names;
	} = $props();

	const to = (r: string) => href({ repo, view, rev: r, path } satisfies Location);
	const groups = $derived([
		{ kind: 'ref' as const, title: 'Refs', names: names.refs },
		{ kind: 'tag' as const, title: 'Tags', names: names.tags }
	]);
</script>

<Menu
	id="revisions"
	name="Revision"
	label={revisionLabel(rev)}
	look={rev === 'main' ? 'main' : 'line'}
>
	<form method="GET" action={href({ repo, view: 'go' })}>
		<label for="rev">Name or id</label>
		<span class="field">
			<input
				id="rev"
				name="rev"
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
	{#each groups as group (group.kind)}
		{#if group.names.length > 0}
			<p class="group">{group.title}</p>
			{#each group.names as named (named.rev)}
				<a
					href={to(named.rev)}
					aria-current={namesRevision(names.refs, rev, named, group.kind) ? 'true' : undefined}
				>
					<span>{named.name}</span>
				</a>
			{/each}
		{/if}
	{/each}
	<hr />
	<a href={href({ repo, view: 'refs' })}>All refs</a>
	<a href={href({ repo, view: 'tags' })}>All tags</a>
</Menu>

<style>
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: var(--space-1) var(--space-2);
		align-items: center;
		padding: 0 0.7rem;
	}
	label {
		grid-column: 1 / -1;
		font-size: var(--small);
		font-weight: 600;
		color: var(--soft);
	}
	.field {
		min-height: 2rem;
		padding: 0 var(--space-3);
	}
	.field input {
		padding: 0.2rem 0;
		font-family: var(--mono);
		font-size: 0.85rem;
	}
</style>
