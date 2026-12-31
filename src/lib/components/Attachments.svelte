<!-- Plans, notes and other files kept beside the history, each open or folded. -->
<script lang="ts">
	import { formatBytes } from '#lib/format.ts';
	import type { AttachmentView } from '#lib/types.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import Prose from './Prose.svelte';
	import When from './When.svelte';

	let {
		attachments,
		now,
		open = false
	}: {
		attachments: AttachmentView[];
		now: number;
		/** Whether the first one is open. */
		open?: boolean;
	} = $props();
</script>

{#if attachments.length > 0}
	<section aria-labelledby="attachments">
		<h3 id="attachments">Attachments <span class="total">({attachments.length})</span></h3>
		{#each attachments as of, n (`${of.kind} ${of.name}`)}
			<details open={open && n === 0}>
				<summary>
					<Icon name="file" />
					<b>{of.name}</b>
					<span class="tag">{of.kind}</span>
					<span class="soft">{of.by}, <When at={of.at} {now} /></span>
				</summary>
				<div class="text">
					{#if of.html === null}
						<p class="soft">
							{formatBytes(of.size)}, not shown here. <code>urd attach --show</code> writes it.
						</p>
					{:else if of.markdown}
						<Prose html={of.html} />
					{:else}
						<!-- eslint-disable-next-line svelte/no-at-html-tags -->
						<pre>{@html of.html}</pre>
					{/if}
				</div>
			</details>
		{/each}
	</section>
{/if}

<style>
	section {
		margin-bottom: var(--space-6);
	}
	h3 {
		font-size: 1.5rem;
		margin-bottom: var(--space-3);
	}
	.total {
		font-family: var(--body);
	}
	details {
		border: 2px solid var(--edge);
	}
	details + details {
		border-top: 0;
	}
	summary {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		padding: var(--space-3) var(--space-4);
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	summary:hover {
		background: var(--tint);
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary .soft {
		margin-left: auto;
		font-size: var(--small);
	}
	.text {
		border-top: 2px solid var(--line);
	}
	.text > p,
	pre {
		margin: 0;
		padding: var(--space-4);
	}
	pre {
		font: 0.875rem/1.6 var(--mono);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
