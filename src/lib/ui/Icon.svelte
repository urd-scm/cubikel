<!-- A small drawing with straight strokes, in the colour of the text around it. -->
<script lang="ts">
	const PATHS = {
		folder: 'M1.5 13.5v-11h5l2 2.5h6v8.5z',
		file: 'M3 1.5h6l4 4v9H3zM9 1.5v4h4',
		exec: 'M3 1.5h6l4 4v9H3zM5.5 7l2.5 2-2.5 2',
		link: 'M3 1.5h6l4 4v9H3zM6 11.5l4-4M6.5 7.5H10V11',
		up: 'M8 14V3M3.5 7.5L8 3l4.5 4.5',
		down: 'M2.5 5.5L8 11l5.5-5.5',
		left: 'M10.5 3l-5 5 5 5',
		right: 'M5.5 3l5 5-5 5',
		plus: 'M8 2v12M2 8h12',
		close: 'M3 3l10 10M13 3L3 13',
		check: 'M2 8.5l4 4 8-9',
		// Out of a room, onto main.
		land: 'M2.5 11V4L5 1.5h6L13.5 4v7M8 5v9.5M5 11.5l3 3 3-3',
		find: 'M11 11l4 4M2 5l3-3h4l3 3v4l-3 3H5L2 9z',
		copy: 'M5 5h9v9H5zM11 5V2H2v9h3'
	};
	let { name }: { name: keyof typeof PATHS } = $props();
</script>

<svg
	class="icon-{name}"
	viewBox="0 0 16 16"
	width="16"
	height="16"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	aria-hidden="true"
	focusable="false"
>
	<path d={PATHS[name]} />
</svg>

<style>
	svg {
		flex: none;
	}
	.icon-folder {
		fill: var(--work);
		stroke: var(--work);
	}
</style>
