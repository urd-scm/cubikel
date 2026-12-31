<!-- Markdown rendered by the server, without raw HTML and sanitised (see markdown.ts). -->
<script lang="ts">
	import CopyScript from './CopyScript.svelte';

	let {
		html,
		script = true
	}: {
		html: string;
		/** Whether to send the script that copies code: once in a page. */ script?: boolean;
	} = $props();
</script>

{#if script}<CopyScript />{/if}

<!-- eslint-disable-next-line svelte/no-at-html-tags -->
<div class="prose">{@html html}</div>

<style>
	.prose {
		padding: var(--space-4) var(--space-5) var(--space-5);
		line-height: 1.65;
		overflow-wrap: anywhere;
		/* A floating image stays inside. */
		display: flow-root;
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
	/* The button that copies a block, put there by copy.js. It shows when it can be of use. */
	.prose :global(.copyable) {
		position: relative;
	}
	.prose :global(.copy) {
		position: absolute;
		top: 6px;
		right: 6px;
		opacity: 0;
	}
	.prose :global(.copyable:hover .copy),
	.prose :global(.copy:focus-visible),
	.prose :global(.copied) {
		opacity: 1;
	}
	@media (hover: none) {
		.prose :global(.copy) {
			opacity: 1;
		}
	}
	.prose :global(pre code) {
		background: none;
		padding: 0;
		font-size: 1em;
	}
	.prose :global(img) {
		max-width: 100%;
	}
	.prose :global(img:not([height])),
	.prose :global(img[width]) {
		height: auto;
	}
	/* An image is its own sign: a link around it stays as it is under the pointer. */
	.prose :global(a:has(img):hover) {
		background: none;
		color: var(--link);
		text-decoration-color: currentcolor;
	}
	.prose :global(.float-right) {
		float: right;
		margin: 0 0 1em 1.5em;
	}
	.prose :global(.float-left) {
		float: left;
		margin: 0 1.5em 1em 0;
	}
	.prose :global(kbd) {
		border: 2px solid var(--line);
		padding: 0 0.35em;
		font-family: var(--mono);
		font-size: 0.85em;
	}
	.prose :global(mark) {
		background: var(--add);
		color: inherit;
	}
	.prose :global(sub),
	.prose :global(sup) {
		line-height: 0;
	}
	.prose :global(details) {
		margin: 0 0 1em;
	}
	.prose :global(summary) {
		cursor: pointer;
	}
	.prose :global(dl),
	.prose :global(figure) {
		margin: 0 0 1em;
	}
	.prose :global(dt) {
		font-weight: 600;
	}
	.prose :global(dd) {
		margin-left: var(--space-5);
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
	.prose :global(thead) {
		background: var(--add);
	}
	/* Only a table with a header is one of data: HTML also uses tables to place things. */
	.prose :global(thead ~ tbody > tr:nth-child(even)) {
		background: var(--tint);
	}
	.prose :global(thead ~ tbody > tr:nth-child(even) code) {
		background: var(--page);
	}
	.prose :global(.align-right) {
		text-align: right;
	}
	.prose :global(.align-center) {
		text-align: center;
	}
	.prose :global(.diagram) {
		margin: 0 0 1.5em;
	}
	.prose :global(.canvas) {
		overflow-x: auto;
	}
	.prose :global(.canvas svg) {
		display: block;
		max-width: 100%;
		height: auto;
	}
	.prose :global(.canvas .least-whole) {
		max-width: none;
	}
	/* A wide diagram shrinks this far, then scrolls. */
	.prose :global(.least-4) {
		min-width: 20rem;
	}
	.prose :global(.least-5) {
		min-width: 25rem;
	}
	.prose :global(.least-6) {
		min-width: 30rem;
	}
	.prose :global(.least-7) {
		min-width: 35rem;
	}
	.prose :global(.least-8) {
		min-width: 40rem;
	}
	.prose :global(.least-9) {
		min-width: 45rem;
	}
	.prose :global(.least-10) {
		min-width: 50rem;
	}
	.prose :global(.least-11) {
		min-width: 55rem;
	}
	.prose :global(.least-12) {
		min-width: 60rem;
	}
	.prose :global(.least-13) {
		min-width: 65rem;
	}
	.prose :global(.least-14) {
		min-width: 70rem;
	}
	.prose :global(.least-15) {
		min-width: 75rem;
	}
	.prose :global(.least-16) {
		min-width: 80rem;
	}
	.prose :global(.least-17) {
		min-width: 85rem;
	}
	.prose :global(.least-18) {
		min-width: 90rem;
	}
	.prose :global(.least-19) {
		min-width: 95rem;
	}
	.prose :global(.least-20) {
		min-width: 100rem;
	}
	.prose :global(.least-21) {
		min-width: 105rem;
	}
	.prose :global(.least-22) {
		min-width: 110rem;
	}
	.prose :global(.least-23) {
		min-width: 115rem;
	}
	.prose :global(.least-24) {
		min-width: 120rem;
	}
	.prose :global(.least-25) {
		min-width: 125rem;
	}
	.prose :global(.least-26) {
		min-width: 130rem;
	}
	.prose :global(.least-27) {
		min-width: 135rem;
	}
	.prose :global(.least-28) {
		min-width: 140rem;
	}
	.prose :global(.least-29) {
		min-width: 145rem;
	}
	.prose :global(.least-30) {
		min-width: 150rem;
	}
	.prose :global(.diagram details) {
		margin-top: var(--space-2);
		font-size: var(--small);
	}
	.prose :global(.diagram summary) {
		color: var(--soft);
		cursor: pointer;
		width: fit-content;
	}
	.prose :global(.diagram details pre) {
		margin-top: var(--space-2);
	}
	/* The parts of a flowchart. What is in a node is dark on a light room, by day and at night. */
	.prose :global(.fc-node) {
		fill: var(--paper);
		stroke: var(--plum);
		stroke-width: 2.5;
		stroke-linejoin: miter;
	}
	.prose :global(.fc-inner) {
		fill: none;
		stroke: var(--plum);
		stroke-width: 2;
	}
	.prose :global(.fc-group) {
		fill: var(--page);
		stroke: var(--edge);
		stroke-width: 2;
	}
	.prose :global(.fc-line) {
		fill: none;
		stroke: var(--edge);
		stroke-width: 2;
	}
	.prose :global(.fc-dotted) {
		stroke-dasharray: 5 5;
	}
	.prose :global(.fc-thick) {
		stroke-width: 4;
	}
	.prose :global(.fc-tip) {
		fill: var(--edge);
	}
	.prose :global(.fc-label) {
		fill: var(--page);
	}
	.prose :global(.fc-text) {
		font-family: var(--body);
		font-size: 15px;
		text-anchor: middle;
		fill: var(--text);
	}
	.prose :global(.fc-in) {
		fill: var(--plum);
	}
	.prose :global(.fc-title),
	.prose :global(.fc-b) {
		font-weight: 600;
	}
	.prose :global(.fc-i) {
		font-style: italic;
	}
</style>
