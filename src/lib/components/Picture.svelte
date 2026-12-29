<!-- The picture of a repository, which fills the box it is in. -->
<script lang="ts">
	import { pictureOf } from '#lib/picture.ts';

	let { repo }: { repo: string } = $props();
</script>

<!-- Our own drawing: the name only chooses it, and is not in it. -->
<!-- eslint-disable-next-line svelte/no-at-html-tags -->
<div class="picture" aria-hidden="true">{@html pictureOf(repo)}</div>

<style>
	.picture {
		background: var(--main);
		overflow: hidden;
		position: relative;
	}
	.picture :global(svg) {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}
</style>
