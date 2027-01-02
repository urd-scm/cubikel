<!-- Who owns a repository, which leads to their profile. -->
<script lang="ts">
	import Face from '#lib/components/Face.svelte';

	let { name }: { name: string } = $props();
</script>

<a class="plain" href="/{name}"><Face {name} size="small" />{name}</a>

<style>
	a {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		font-weight: 600;
		overflow-wrap: anywhere;
	}
</style>
