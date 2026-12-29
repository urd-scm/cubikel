<!-- The languages of a repository: a bar of their shares, and the list that says them. -->
<script lang="ts">
	import { percent, type LanguageShare } from '#lib/languages.ts';

	let { languages }: { languages: LanguageShare[] } = $props();

	// Where each part starts, in the whole. The page's policy forbids inline styles, so the
	// parts are placed by the attributes of a drawing.
	const parts = $derived(
		languages.map((language, i) => ({
			...language,
			start: languages.slice(0, i).reduce((sum, { share }) => sum + share, 0)
		}))
	);
	const at = (share: number) => `${(share * 100).toFixed(3)}%`;
</script>

<svg class="shares" aria-hidden="true">
	{#each parts as { name, colour, share, start } (name)}
		<rect x={at(start)} width={at(share)} height="100%" fill={colour} />
	{/each}
	{#each parts.slice(1) as { name, start } (name)}
		<line class="wall" x1={at(start)} x2={at(start)} y1="0" y2="100%" />
	{/each}
</svg>
<ul>
	{#each languages as { name, colour, share } (name)}
		<li>
			<svg class="key" viewBox="0 0 12 12" aria-hidden="true">
				<rect width="12" height="12" fill={colour} />
			</svg>
			<span class="name">{name}</span>
			<span class="share">{percent(share)}</span>
		</li>
	{/each}
</ul>

<style>
	.shares {
		display: block;
		box-sizing: border-box;
		width: 100%;
		height: 1.1rem;
		border: 2px solid var(--edge);
	}
	.wall {
		stroke: var(--edge);
		stroke-width: 2;
	}
	ul {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-4);
		list-style: none;
		margin: var(--space-3) 0 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		gap: 0.45rem;
	}
	.key {
		width: 0.75rem;
		height: 0.75rem;
		flex: none;
	}
	.name {
		font-weight: 600;
	}
	.share {
		color: var(--soft);
		font-variant-numeric: tabular-nums;
	}
</style>
