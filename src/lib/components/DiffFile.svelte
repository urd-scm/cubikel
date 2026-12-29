<!--
	One file of a diff: what became of it, its hunks with both sides' line numbers, or why
	they are left out.
-->
<script lang="ts">
	import { formatBytes } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import type { FileDiffView } from '#lib/types.ts';

	let {
		repo,
		changeset,
		parent,
		file,
		nextPage
	}: {
		repo: string;
		/** The changeset compared to, in hex. */
		changeset: string;
		/** The changeset compared from, in hex; null for none. */
		parent: string | null;
		file: FileDiffView;
		/** The URL of the page that shows this file's hunks, if this one leaves them out. */
		nextPage: string | null;
	} = $props();

	const kindName = { file: 'file', exec: 'executable', link: 'symbolic link', dir: 'folder' };

	/** The kind and size of each side of a file, as an omission names them. */
	function sides(file: FileDiffView): string {
		const named: string[] = [];
		if (file.before) {
			named.push(`${kindName[file.before.kind]}, ${formatBytes(file.before.size)} before`);
		}
		if (file.after) {
			named.push(`${kindName[file.after.kind]}, ${formatBytes(file.after.size)} after`);
		}
		return named.join('; ');
	}
</script>

<section class="file {file.change}" id={file.anchor} aria-labelledby="{file.anchor}-path">
	<header>
		<Icon name="file" />
		<h3 id="{file.anchor}-path" class="path written">
			{#if file.fromPath && file.fromPath !== file.path}
				<span class="from">{file.fromPath}</span><span class="arrow" aria-label="to"> → </span>
			{/if}
			{#if file.after}
				<a class="plain" href={href({ repo, view: 'blob', rev: changeset, path: file.path })}>
					{file.path}
				</a>
			{:else if parent}
				<a class="plain" href={href({ repo, view: 'blob', rev: parent, path: file.path })}>
					{file.path}
				</a>
			{:else}
				{file.path}
			{/if}
		</h3>
		<span class="became">{file.label}</span>
		{#if file.added || file.removed}
			<span class="counts">
				<span class="plus">+{file.added}</span>
				<span class="minus">−{file.removed}</span>
			</span>
		{/if}
	</header>

	{#if file.omitted}
		<p class="omitted">
			{file.omitted}
			{sides(file)}.
			{#if file.onNextPage && nextPage}<a href={nextPage}>
					Show its changes on the next page
				</a>.{/if}
		</p>
	{:else if file.hunks.length === 0}
		<p class="omitted">
			{#if file.change === 'mode'}The contents are the same; only the kind changed.{:else if file.after && file.after.size === 0}An
				empty file.{:else}No line differs.{/if}
		</p>
	{:else}
		<div class="hunks">
			<table>
				<colgroup><col class="cn" /><col class="cn" /><col class="cs" /><col /></colgroup>
				<thead class="hidden">
					<tr>
						<th scope="col">Line before</th>
						<th scope="col">Line after</th>
						<th scope="col">Change</th>
						<th scope="col">Text</th>
					</tr>
				</thead>
				{#each file.hunks as hunk, h (h)}
					<tbody>
						<tr class="h"><td colspan="4">{hunk.header}</td></tr>
						{#each hunk.lines as line, i (i)}
							<!-- The HTML of a line comes from the server's highlighter, which escapes the code. -->
							<!-- eslint-disable svelte/no-at-html-tags -->
							<!-- prettier-ignore -->
							<tr class={line.kind === 'added' ? 'a' : line.kind === 'removed' ? 'r' : 'u'}><td class="n">{line.before ?? ''}</td><td class="n">{line.after ?? ''}</td><td class="s">{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ''}</td><td class="t">{#if line.html !== null}{@html line.html}{:else}{line.text}{/if}{#if line.notUtf8}<i> (not UTF-8)</i>{/if}{#if line.noNewline}<i> (no newline at the end)</i>{/if}</td></tr>
						{/each}
					</tbody>
				{/each}
			</table>
		</div>
	{/if}
</section>

<style>
	.file {
		border: 2px solid var(--edge);
		margin-bottom: var(--space-4);
		overflow: hidden;
		scroll-margin-top: var(--space-4);
		/* Laid out and painted only near the screen: a changeset of many files opens fast. */
		content-visibility: auto;
		contain-intrinsic-size: auto 16rem;
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		padding: var(--space-2) var(--space-4);
		border-bottom: 2px solid var(--edge);
	}
	.path {
		font-size: 1rem;
		overflow-wrap: anywhere;
		flex: 1 1 auto;
		min-width: 0;
	}
	.from {
		color: var(--soft);
	}
	.arrow {
		color: var(--soft);
	}
	.became {
		font-size: var(--small);
		color: var(--soft);
	}
	.added .became {
		color: var(--link);
	}
	.removed .became {
		color: var(--bad);
	}
	.counts {
		font-family: var(--mono);
		font-size: var(--small);
		display: flex;
		gap: var(--space-2);
	}
	.plus {
		color: var(--link);
	}
	.minus {
		color: var(--bad);
	}
	.omitted {
		margin: 0;
		padding: var(--space-3) var(--space-4);
		color: var(--soft);
		font-size: var(--small);
	}
	.hunks {
		overflow-x: auto;
		font-family: var(--mono);
		font-size: 0.875rem;
		line-height: 1.6;
		font-variant-ligatures: none;
		tab-size: 4;
	}
	.hunks :global(table) {
		border-collapse: collapse;
		min-width: 100%;
	}
	.hunks :global(col.cn) {
		width: 3.5rem;
	}
	.hunks :global(col.cs) {
		width: 1.25rem;
	}
	.hunks :global(td) {
		padding: 0;
		vertical-align: top;
	}
	.hunks :global(.h td) {
		background: var(--tint);
		color: var(--soft);
		padding: 0.1rem var(--space-4);
	}
	.hunks :global(.n) {
		text-align: right;
		padding: 0 var(--space-2);
		color: var(--soft);
		user-select: none;
		min-width: 3.5rem;
	}
	.hunks :global(.s) {
		text-align: center;
		user-select: none;
		font-weight: 700;
	}
	.hunks :global(.t) {
		white-space: pre;
		padding-right: var(--space-4);
	}
	.hunks :global(.t i) {
		color: var(--soft);
	}
	.hunks :global(tr.a) {
		background: var(--add);
	}
	.hunks :global(tr.a .s),
	.hunks :global(tr.a .n) {
		color: var(--link);
	}
	.hunks :global(tr.r) {
		background: var(--del);
	}
	.hunks :global(tr.r .s),
	.hunks :global(tr.r .n) {
		color: var(--bad);
	}
</style>
