<!-- The name Urd, drawn as walls. It takes the colour of the text around it. -->
<script lang="ts">
	import { wordmark } from './draw.js';

	let { height = 26 }: { height?: number } = $props();
	const drawn = $derived(
		wordmark().replace('<svg', `<svg width="${height * 2.22}" height="${height}"`)
	);
</script>

<!-- Our own drawing: nothing in it comes from outside. -->
<!-- eslint-disable-next-line svelte/no-at-html-tags -->
<span class="wordmark" role="img" aria-label="Urd">{@html drawn}</span>

<style>
	.wordmark {
		--ink: currentColor;
		display: block;
		line-height: 0;
	}
</style>
