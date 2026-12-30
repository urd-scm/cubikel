<!-- Who owns a repository, which leads to their profile. -->
<script lang="ts">
	import Who from '#lib/ui/Who.svelte';

	let { name }: { name: string } = $props();
</script>

<a class="plain" href="/{name}"><Who {name} size="small" />{name}</a>

<style>
	a {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		font-weight: 600;
		overflow-wrap: anywhere;
	}
</style>
