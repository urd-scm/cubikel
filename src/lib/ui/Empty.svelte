<!-- Nothing to show: a picture of why, what it means, and what to do. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { RoomState } from './draw.js';
	import Sign from './Sign.svelte';

	let {
		state = 'planned',
		title,
		level = 2,
		children
	}: { state?: RoomState; title: string; level?: 1 | 2; children?: Snippet } = $props();
</script>

<div class="empty">
	<Sign {state} size="large" />
	<svelte:element this={`h${level}`} class="title">{title}</svelte:element>
	{@render children?.()}
</div>
