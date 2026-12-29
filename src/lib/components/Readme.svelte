<!-- A README: Markdown rendered safely by the server, or plain text. -->
<script lang="ts">
	import { baseName } from '#lib/paths.ts';
	import Prose from './Prose.svelte';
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
		<Prose html={readme.html} />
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
	.text {
		margin: 0;
		padding: var(--space-4);
		white-space: pre-wrap;
		font-family: var(--mono);
		font-size: 0.875rem;
	}
</style>
