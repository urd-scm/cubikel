<!-- A form to write a comment. -->
<script lang="ts">
	import type { Problem } from '#lib/server/accounts.ts';
	import Button from '#lib/ui/Button.svelte';

	let {
		action,
		id,
		label,
		send,
		hidden = {},
		problem = null,
		cancel
	}: {
		action: string;
		/** The id of the field. */
		id: string;
		label: string;
		/** What the button says. */
		send: string;
		/** What goes with the text. */
		hidden?: Record<string, string | number>;
		/** Why this very form was refused. */
		problem?: Problem | null;
		/** Where to go to write nothing. */
		cancel?: string;
	} = $props();
</script>

<form method="POST" {action}>
	{#each Object.entries(hidden) as [name, value] (name)}
		<input type="hidden" {name} {value} />
	{/each}
	<label class="label">
		{label}
		<span class={['field', { wrong: problem }]}>
			<textarea
				name="text"
				{id}
				rows="4"
				required
				aria-invalid={problem ? 'true' : undefined}
				aria-describedby="{id}-about">{problem?.typed.text ?? ''}</textarea
			>
		</span>
		<small id="{id}-about" class={{ bad: problem }}>{problem?.message ?? 'Markdown works.'}</small>
	</label>
	<div class="ways">
		<Button type="submit" size="small">{send}</Button>
		{#if cancel}<Button look="quiet" size="small" href={cancel}>Cancel</Button>{/if}
	</div>
</form>

<style>
	form {
		display: grid;
		gap: var(--space-3);
	}
	.ways {
		display: flex;
		gap: var(--space-3);
	}
</style>
