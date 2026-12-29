<!-- A person (a disc) or an agent (a diamond), with the first letter of its name. -->
<script lang="ts">
	let {
		name,
		kind = 'person',
		size = 'normal'
	}: { name: string; kind?: 'person' | 'agent'; size?: 'small' | 'normal' } = $props();
	const letter = $derived((/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '?').toUpperCase());
</script>

<span class={['who', kind, size]} aria-hidden="true">{letter}</span>

<style>
	.small {
		--s: 1.6rem;
	}
</style>
