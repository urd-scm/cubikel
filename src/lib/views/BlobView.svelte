<!-- A file at a revision: its code highlighted, an image shown, or what it is, named. -->
<script lang="ts">
	import AtBar from '#lib/components/AtBar.svelte';
	import CodeView from '#lib/components/CodeView.svelte';
	import PathTrail from '#lib/components/PathTrail.svelte';
	import Prose from '#lib/components/Prose.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Segments from '#lib/ui/Segments.svelte';
	import Sign from '#lib/ui/Sign.svelte';
	import { formatBytes, plural } from '#lib/format.ts';
	import { baseName, href, parent } from '#lib/paths.ts';
	import type { BlobPage } from '#lib/server/pages.ts';

	let { page, description, now }: { page: BlobPage; description: string; now: number } = $props();
	const location = $derived({
		repo: page.repo,
		view: 'blob' as const,
		rev: page.at.rev,
		path: page.path
	});
	const file = $derived(page.file);
	const display = $derived(file.display);
	const asCode = $derived(display.kind === 'code' && display.rendered);
	const code = $derived(`${href(location)}?view=code`);
	const rawLink = $derived(href({ ...location, view: 'raw' }));
	const kindName = { file: 'File', exec: 'Executable', link: 'Symbolic link', dir: 'Folder' };
</script>

<svelte:head>
	<title>{page.path} · {page.repo} · Urd forge</title>
</svelte:head>

<RepoHeader repo={page.repo} {description} tab="files" rev={page.at.rev} />
<AtBar
	repo={page.repo}
	names={page.names}
	view="blob"
	path={page.path}
	at={page.at}
	{now}
	permalink={href({ ...location, rev: page.at.changeset.id }) + (asCode ? '?view=code' : '')}
/>
<PathTrail repo={page.repo} rev={page.at.rev} path={page.path} />

<div class="file">
	<header>
		{#if asCode || display.kind === 'markdown'}
			<Segments
				label="Views of the file"
				ways={[
					{ label: 'Preview', href: href(location), current: !asCode },
					{ label: 'Code', href: code, current: asCode }
				]}
			/>
		{/if}
		<p class="facts">
			<span>{kindName[file.kind]}</span>
			<span>{formatBytes(file.size)}</span>
			{#if display.kind === 'code'}
				<span>{plural(display.lines.length, 'line')}</span>
				{#if display.language}<span>{display.language}</span>{/if}
			{:else if display.kind === 'markdown'}
				<span>{plural(display.lines, 'line')}</span>
			{/if}
			{#if 'utf8' in display && !display.utf8}
				<span>not UTF-8: shown with replacement characters</span>
			{/if}
		</p>
		<p class="links">
			{#if display.kind !== 'restricted'}
				<Button look="line" size="small" href={rawLink}>Raw</Button>
			{/if}
			<Button look="line" size="small" href={href({ ...location, view: 'log' })}>History</Button>
		</p>
	</header>

	{#if display.kind === 'code'}
		<CodeView lines={display.lines} />
		{#if !display.finalNewline}<p class="end">No newline at the end of the file.</p>{/if}
	{:else if display.kind === 'markdown'}
		<div class="rendered"><Prose html={display.html} /></div>
	{:else}
		<div class="shown">
			{#if display.kind === 'image'}
				<img src={rawLink} alt={baseName(page.path)} />
			{:else if display.kind === 'binary'}
				<p>
					A binary file, not shown. <a href={rawLink}>Download its {formatBytes(file.size)}</a>.
				</p>
			{:else if display.kind === 'large'}
				<p>
					This file is {formatBytes(file.size)}: the forge shows files up to {formatBytes(
						display.limit
					)}.
					<a href={rawLink}>Its raw bytes</a>.
				</p>
			{:else if display.kind === 'restricted'}
				<div class="closed">
					<Sign state="private" />
					<p>
						This file is in the restricted region <span class="mono">{display.region}</span>: the
						forge does not read its contents. Its contents' id is
						<span class="mono">{file.content}</span>.
						{#if display.folder !== null}<a
								href={href({ ...location, view: 'tree', path: display.folder })}
							>
								The folder of the region
							</a>.{/if}
					</p>
				</div>
			{:else if display.kind === 'link'}
				<p>
					A symbolic link to <span class="mono">{display.target}</span>.
					{#if parent(page.path) !== null}<a
							href={href({ ...location, view: 'tree', path: parent(page.path) ?? '' })}
						>
							The folder that holds it
						</a>.{/if}
				</p>
			{:else}
				<p>An empty file.</p>
			{/if}
		</div>
	{/if}
</div>

<style>
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-4);
		padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
		border: 2px solid var(--edge);
	}
	.facts,
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-3);
	}
	.links {
		margin-left: auto;
	}
	.rendered {
		border: 2px solid var(--edge);
		border-top: 0;
	}
	.facts {
		color: var(--soft);
		font-size: var(--small);
	}
	.shown {
		border: 2px solid var(--edge);
		border-top: 0;
		padding: var(--space-5);
		overflow-wrap: anywhere;
	}
	.closed {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--space-4);
		align-items: center;
	}
	img {
		display: block;
		max-width: 100%;
		height: auto;
		background: repeating-conic-gradient(var(--tint) 0 25%, var(--page) 0 50%) 0 0 / 16px 16px;
	}
	.end {
		font-size: var(--small);
		color: var(--soft);
		margin-top: var(--space-2);
	}
</style>
