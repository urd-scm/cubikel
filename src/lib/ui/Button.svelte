<!--
	A button, or a link that looks like one when it has an `href`. `look`: plain for the one
	thing to do here, line for the rest, quiet in a dense place, main for what goes to main,
	fix for a conflict, stop for what cannot be undone.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	type Look = 'plain' | 'line' | 'quiet' | 'main' | 'fix' | 'stop';
	let {
		look = 'plain',
		size = 'normal',
		href,
		children,
		...rest
	}: {
		look?: Look;
		size?: 'small' | 'normal' | 'large';
		href?: string;
		children: Snippet;
	} & Omit<HTMLAnchorAttributes, 'href' | 'type'> &
		Omit<HTMLButtonAttributes, 'type'> & { type?: 'submit' | 'button' | 'reset' } = $props();
	const classes = $derived([
		'btn',
		look !== 'plain' && look,
		{ small: 'sm', normal: '', large: 'lg' }[size]
	]);
</script>

{#if href !== undefined}
	<a {...rest as HTMLAnchorAttributes} {href} class={classes}>{@render children()}</a>
{:else}
	<button type="button" {...rest as HTMLButtonAttributes} class={classes}>
		{@render children()}
	</button>
{/if}
