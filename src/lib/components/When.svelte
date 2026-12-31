<!-- How long ago something was, with the exact time under the pointer. -->
<script lang="ts">
	import { relativeTime } from '#lib/format.ts';

	let { at, now }: { /** In seconds since the epoch. */ at: number; now: number } = $props();
	const iso = $derived(new Date(at * 1000).toISOString());
</script>

<time datetime={iso} title={`${iso.slice(0, 16).replace('T', ' ')} UTC`}>
	{relativeTime(at, now)}
</time>
