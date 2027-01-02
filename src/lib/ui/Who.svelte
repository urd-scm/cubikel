<!--
	A person (a disc) or an agent (a diamond), with the first letter of its name, or with the
	picture at `src`.
-->
<script lang="ts">
	let {
		name,
		kind = 'person',
		size = 'normal',
		src
	}: {
		name: string;
		kind?: 'person' | 'agent';
		size?: 'small' | 'normal' | 'large';
		src?: string;
	} = $props();
	const letter = $derived((/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '?').toUpperCase());
</script>

{#if src}
	<img class={['who', kind, size]} {src} alt="" />
{:else}
	<span class={['who', kind, size]} aria-hidden="true">{letter}</span>
{/if}

<style>
	.small {
		--s: 1.6rem;
	}
	.large {
		--s: 7rem;
	}
	img {
		object-fit: cover;
		background: var(--tint);
	}
</style>
