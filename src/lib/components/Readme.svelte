<!-- A README: Markdown rendered safely by the server, or plain text. -->
<script lang="ts">
	import { baseName } from '#lib/paths.ts';
	import type { ReadmeView } from '#lib/types.ts';

	let { readme, link }: { readme: ReadmeView; link: string } = $props();
</script>

<section class="readme" aria-labelledby="readme-title">
	<header>
		<h2 id="readme-title" class="written">
			<a class="plain" href={link}>{baseName(readme.path)}</a>
		</h2>
	</header>
	{#if readme.markdown}
		<!-- Rendered without raw HTML and sanitised on the server (see markdown.ts). -->
		<!-- eslint-disable-next-line svelte/no-at-html-tags -->
		<div class="prose">{@html readme.html}</div>
	{:else}
		<!-- eslint-disable-next-line svelte/no-at-html-tags -->
		<pre class="text">{@html readme.html}</pre>
	{/if}
</section>

<style>
	.readme {
		border: 2px solid var(--edge);
		margin-top: var(--space-5);
	}
	header {
		padding: var(--space-2) var(--space-4);
		border-bottom: 2px solid var(--edge);
	}
	h2 {
		font-size: 1rem;
	}
	.prose {
		padding: var(--space-4) var(--space-5) var(--space-5);
		max-width: 52rem;
		line-height: 1.65;
		overflow-wrap: anywhere;
	}
	.text {
		margin: 0;
		padding: var(--space-4);
		white-space: pre-wrap;
		font-family: var(--mono);
		font-size: 0.875rem;
	}
	.prose :global(h1),
	.prose :global(h2),
	.prose :global(h3) {
		margin: 1.4em 0 0.5em;
		font-family: var(--body);
		line-height: 1.25;
	}
	.prose :global(h1) {
		font-size: 1.8rem;
	}
	.prose :global(h2) {
		font-size: 1.4rem;
		padding-bottom: 0.25em;
		border-bottom: 2px solid var(--line);
	}
	.prose > :global(:first-child) {
		margin-top: 0;
	}
	.prose :global(p),
	.prose :global(ul),
	.prose :global(ol),
	.prose :global(table),
	.prose :global(blockquote),
	.prose :global(pre) {
		margin: 0 0 1em;
	}
	.prose :global(code) {
		overflow-wrap: anywhere;
	}
	.prose :global(pre) {
		background: var(--tint);
		padding: var(--space-3) var(--space-4);
		overflow-x: auto;
		font-family: var(--mono);
		font-size: 0.875rem;
	}
	.prose :global(pre code) {
		background: none;
		padding: 0;
		font-size: 1em;
	}
	.prose :global(img) {
		max-width: 100%;
		height: auto;
	}
	.prose :global(blockquote) {
		border-left: 4px solid var(--line);
		padding-left: var(--space-4);
		color: var(--soft);
	}
	.prose :global(table) {
		border-collapse: collapse;
	}
	.prose :global(th),
	.prose :global(td) {
		border: 2px solid var(--line);
		padding: var(--space-1) var(--space-3);
	}
	.prose :global(.align-right) {
		text-align: right;
	}
	.prose :global(.align-center) {
		text-align: center;
	}
</style>
