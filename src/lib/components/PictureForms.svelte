<!-- The forms that change the two pictures of a person or an organization. -->
<script lang="ts">
	import Button from '#lib/ui/Button.svelte';
	import { pictureAt } from '#lib/people.ts';
	import Face from './Face.svelte';
	import Picture from './Picture.svelte';

	let {
		name,
		picture,
		banner,
		problem,
		done
	}: {
		name: string;
		/** The ids of those it has; empty for none. */
		picture: string;
		banner: string;
		/** What was wrong with the last one sent, and with which. */
		problem: { form: string; message: string } | null | undefined;
		/** Which one was just changed, and what to say of it. */
		done: { done?: string; message?: string } | null;
	} = $props();

	const forms = $derived([
		{ which: 'picture', title: 'Profile picture', has: picture !== '' },
		{ which: 'banner', title: 'Banner', has: banner !== '' }
	]);
</script>

<div class="pictures">
	{#each forms as { which, title, has } (which)}
		{const wrong = $derived(problem?.form === which ? problem.message : null)}
		<form method="POST" action="?/picture&which={which}" enctype="multipart/form-data">
			<h3>{title}</h3>
			{#if which === 'picture'}
				<Face {name} size="large" />
			{:else if banner}
				<img class="banner" src={pictureAt(banner)} alt="" />
			{:else}
				<div class="banner"><Picture repo={name} /></div>
			{/if}
			<label>
				<span class="hidden">{title}: a file</span>
				<input
					class="file"
					type="file"
					name="file"
					accept="image/png,image/jpeg,image/webp,image/gif"
					aria-describedby="{which}-about"
				/>
			</label>
			{#if wrong}
				<small class="bad" id="{which}-about" role="alert">{wrong}</small>
			{:else}
				<small class="soft" id="{which}-about">
					{which === 'picture' ? 'Cut to a square.' : 'Wide is best: 4 times its height.'} PNG, JPEG,
					WebP or GIF, 8 MB at most.
				</small>
			{/if}
			<div class="act">
				<Button type="submit" name="do" value="save" look="line">
					Save the {which}
				</Button>
				{#if has}
					<Button type="submit" name="do" value="remove" look="line">Remove it</Button>
				{/if}
				{#if done?.done === which}<p role="status">{done.message}</p>{/if}
			</div>
		</form>
	{/each}
</div>

<style>
	.pictures,
	form {
		display: grid;
		gap: var(--space-6);
	}
	form {
		gap: var(--space-3);
		justify-items: start;
	}
	.banner {
		width: 100%;
		height: 8rem;
		object-fit: cover;
	}
	.banner > :global(.picture) {
		height: 100%;
	}
	.act {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3) var(--space-4);
	}
	.bad {
		color: var(--bad);
		font-weight: 600;
	}
</style>
