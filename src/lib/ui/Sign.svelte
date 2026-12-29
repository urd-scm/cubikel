<!-- A room that tells a state. Give the state in words beside it, or as its label. -->
<script lang="ts">
	import { sign, type RoomState } from './draw.js';

	let {
		state,
		size = 'normal',
		label = ''
	}: { state: RoomState; size?: 'small' | 'normal' | 'large'; label?: string } = $props();
</script>

<!-- Our own drawing: nothing in it comes from outside. -->
<!-- eslint-disable svelte/no-at-html-tags -->
{#if label}
	<span class="sign {size}" role="img" aria-label={label}>{@html sign(state)}</span>
{:else}
	<span class="sign {size}" aria-hidden="true">{@html sign(state)}</span>
{/if}

<style>
	.sign {
		display: block;
		flex: none;
		line-height: 0;
		width: 3.5rem;
	}
	.small {
		width: 1.7rem;
	}
	.large {
		width: 7rem;
	}
</style>
