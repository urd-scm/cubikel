<!--
	A button that opens a menu under it, with no script: the browser opens the menu, closes it on
	a click elsewhere or Escape, and places it. `label` is what the button shows, `name` what it is
	for. The menu holds links, `.group` titles and `hr` lines.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	let {
		id,
		name,
		label,
		look = 'line',
		children
	}: {
		id: string;
		name: string;
		label: string;
		look?: 'line' | 'main';
		children: Snippet;
	} = $props();
</script>

<div class="menus">
	<button type="button" class={['btn', 'sm', look]} popovertarget={id} title={label}>
		<span class="hidden">{name}</span><span>{label}</span><Icon name="down" />
	</button>
	<div class="menu" {id} popover="auto" role="group" aria-label={name}>
		{@render children()}
	</div>
</div>
