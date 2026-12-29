<!-- The entries of a directory: folders first, each with what it holds. -->
<script lang="ts">
	import { formatBytes, plural } from '#lib/format.ts';
	import { href, joinPath, parent } from '#lib/paths.ts';
	import type { EntryView } from '#lib/types.ts';
	import Icon from '#lib/ui/Icon.svelte';

	let {
		repo,
		rev,
		path,
		entries
	}: { repo: string; rev: string; path: string; entries: EntryView[] } = $props();

	const up = $derived(parent(path));

	function contents(entry: EntryView): string {
		if (entry.kind !== 'dir')
			return entry.kind === 'link' ? 'symbolic link' : entry.kind === 'exec' ? 'executable' : '';
		const parts = [plural(entry.files, 'file')];
		if (entry.dirs > 0) parts.push(plural(entry.dirs, 'folder'));
		return parts.join(', ');
	}
</script>

<table class="table listing">
	<caption class="hidden">The entries of {path === '' ? 'the root' : path}</caption>
	<thead class="hidden">
		<tr><th scope="col">Name</th><th scope="col">Contents</th><th scope="col">Size</th></tr>
	</thead>
	<tbody>
		{#if up !== null}
			<tr>
				<td class="name" colspan="3">
					<a class="plain" href={href({ repo, view: 'tree', rev, path: up })}>
						<Icon name="up" /><span>..</span><span class="hidden">(parent folder)</span>
					</a>
				</td>
			</tr>
		{/if}
		{#each entries as entry (entry.name)}
			{const target = $derived(joinPath(path, entry.name))}
			<tr>
				<td class="name">
					<a
						class="plain"
						href={href({ repo, view: entry.kind === 'dir' ? 'tree' : 'blob', rev, path: target })}
					>
						<Icon name={entry.kind === 'dir' ? 'folder' : entry.kind} /><span>{entry.name}</span>
					</a>
					{#if entry.restricted !== null}
						<span class="tag">restricted region {entry.restricted}</span>
					{/if}
				</td>
				<td class="contents">{contents(entry)}</td>
				<td class="size">{formatBytes(entry.size)}</td>
			</tr>
		{:else}
			<tr><td colspan="3" class="contents">This folder is empty.</td></tr>
		{/each}
	</tbody>
</table>

<style>
	.listing {
		/* Not collapsed, so that the lines between rows stop at the walls. */
		border-collapse: separate;
		border-spacing: 0;
		border: 2px solid var(--edge);
	}
	.listing td {
		padding: 0.5rem var(--space-4);
		vertical-align: middle;
		white-space: normal;
	}
	.listing tr:last-child td {
		border-bottom: 0;
	}
	.name a {
		display: inline-flex;
		align-items: center;
		gap: var(--space-3);
		font-weight: 500;
		overflow-wrap: anywhere;
	}
	.listing .contents,
	.listing .size {
		color: var(--soft);
		font-size: var(--small);
		white-space: nowrap;
	}
	.listing .size {
		text-align: right;
		width: 1%;
	}
	@media (max-width: 40rem) {
		.listing .contents {
			display: none;
		}
	}
</style>
