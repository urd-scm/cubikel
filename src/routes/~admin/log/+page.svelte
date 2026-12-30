<script lang="ts">
	import Events from '#lib/components/Events.svelte';
	import Button from '#lib/ui/Button.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Log · Admin settings · Urd forge</title>
</svelte:head>

<h1>Log</h1>

<Events events={data.events} now={data.now} />
{#if data.events.length === 0}<p class="soft">Nothing is older.</p>{/if}
<p class="turns">
	{#if !data.first}<Button look="line" size="small" href="/~admin/log">Latest</Button>{/if}
	{#if data.more}
		<Button look="line" size="small" href="/~admin/log?before={data.events.at(-1)?.id}">
			Older
		</Button>
	{/if}
</p>

<style>
	.turns {
		display: flex;
		gap: var(--space-3);
		margin-top: var(--space-4);
	}
</style>
