<!-- A few ways to see one thing, each at its own address: a small switch made of links. -->
<script lang="ts">
	let {
		label,
		ways
	}: { label: string; ways: { label: string; href: string; current: boolean }[] } = $props();
</script>

<nav class="segments sm" aria-label={label}>
	{#each ways as way (way.label)}
		<a href={way.href} aria-current={way.current ? 'page' : undefined}>{way.label}</a>
	{/each}
</nav>
