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
		short = false,
		end = false,
		children
	}: {
		id: string;
		name: string;
		label: string;
		/** Plain for the one thing to do here, as a button. */
		look?: 'plain' | 'line' | 'main';
		/** For a few choices: the menu is as tall as they are. */
		short?: boolean;
		/** For a button at the right of the page: the menu ends where it ends. */
		end?: boolean;
		children: Snippet;
	} = $props();
</script>

<div class="menus">
	<button
		type="button"
		class={['btn', 'sm', look !== 'plain' && look]}
		popovertarget={id}
		title={label}
	>
		<span class="hidden">{name}</span><span>{label}</span><Icon name="down" />
	</button>
	<div class={['menu', { short, end }]} {id} popover="auto" role="group" aria-label={name}>
		{@render children()}
	</div>
</div>
