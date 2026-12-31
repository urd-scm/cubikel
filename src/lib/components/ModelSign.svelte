<!--
	The sign of an agent's model in a disc; a diamond in it, the sign of any agent, for a model
	without one. The drawings are one file, kept by the browser.
-->
<script lang="ts">
	import signs from '#lib/assets/models.svg?no-inline';
	import { modelSign } from '#lib/models.ts';

	let { model, small = false }: { model: string; small?: boolean } = $props();
	const sign = $derived(modelSign(model));
</script>

<span class={['who', 'model', { small }]} aria-hidden="true">
	<svg viewBox="0 0 24 24">
		{#if sign}<use href="{signs}#{sign}" />{:else}<path
				fill="currentColor"
				d="M12 3l9 9-9 9-9-9z"
			/>{/if}
	</svg>
</span>

<style>
	.small {
		--s: 1.35rem;
		vertical-align: middle;
	}
</style>
