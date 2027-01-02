<!-- Someone who has an account, or an organization: the picture they chose, or a letter. -->
<script lang="ts">
	import { page } from '$app/state';
	import { pictureAt } from '#lib/people.ts';
	import Who from '#lib/ui/Who.svelte';

	let { name, size }: { name: string; size?: 'small' | 'normal' | 'large' } = $props();
	const picture = $derived(page.data.pictures?.get(name));
</script>

<Who {name} {size} src={picture ? pictureAt(picture) : undefined} />
