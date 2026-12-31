<!-- The script that copies the code blocks of rendered Markdown: once in a page that has some. -->
<script lang="ts">
	import copy from '#lib/copy.js?raw';
</script>

<svelte:head>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html `<script>${copy}<${'/'}script>`}
</svelte:head>
