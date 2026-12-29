<!-- Views of one thing, each at its own address. The open one is a room that faces its page. -->
<script lang="ts">
	let {
		label,
		tabs
	}: { label: string; tabs: { label: string; href: string; current: boolean }[] } = $props();
</script>

<nav class="tabs" aria-label={label}>
	{#each tabs as tab (tab.label)}
		<a class="tab" href={tab.href} aria-current={tab.current ? 'page' : undefined}>{tab.label}</a>
	{/each}
</nav>
