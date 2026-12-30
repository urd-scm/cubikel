<!-- A field of a form with its label, what to know before typing, and what was wrong. -->
<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	let {
		label,
		name,
		id = name,
		hint,
		problem,
		...rest
	}: {
		label: string;
		name: string;
		id?: string;
		hint?: string;
		/** Why what was typed was refused. */
		problem?: string | null;
	} & HTMLInputAttributes = $props();
	const about = $derived(problem || hint ? `${id}-about` : undefined);
</script>

<label class="label">
	{label}
	<span class={['field', { wrong: problem }]}>
		<input
			type="text"
			{...rest}
			{name}
			{id}
			aria-invalid={problem ? 'true' : undefined}
			aria-describedby={about}
		/>
	</span>
	{#if problem}
		<small class="bad" id={about}>{problem}</small>
	{:else if hint}
		<small id={about}>{hint}</small>
	{/if}
</label>
