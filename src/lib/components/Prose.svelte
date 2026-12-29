<!-- Markdown rendered by the server, without raw HTML and sanitised (see markdown.ts). -->
<script lang="ts">
	let { html }: { html: string } = $props();
</script>

<!-- eslint-disable-next-line svelte/no-at-html-tags -->
<div class="prose">{@html html}</div>

<style>
	.prose {
		padding: var(--space-4) var(--space-5) var(--space-5);
		max-width: 52rem;
		line-height: 1.65;
		overflow-wrap: anywhere;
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
