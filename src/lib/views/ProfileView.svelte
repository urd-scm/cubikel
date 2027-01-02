<!-- What anyone sees of a person or an organization: who it is, and what it owns. -->
<script lang="ts">
	import Picture from '#lib/components/Picture.svelte';
	import { formatDay } from '#lib/format.ts';
	import { otherName, pictureAt, type Profile } from '#lib/people.ts';
	import { besideOwner, href } from '#lib/paths.ts';
	import Button from '#lib/ui/Button.svelte';
	import Face from '#lib/components/Face.svelte';

	let {
		page
	}: {
		page: {
			profile: Profile;
			repositories: { name: string; description: string; private: boolean }[];
			/** The name the next page of them starts after; null for none. */
			next: string | null;
			makes: boolean;
		};
	} = $props();
	const { profile, repositories } = $derived(page);
	const title = $derived(profile.displayName || profile.name);
</script>

<svelte:head>
	<title>{title} · Cubikel</title>
</svelte:head>

<div class="head">
	<div class="naming">
		<Face name={profile.name} size="large" />
		<div class="words">
			<h1>{title}</h1>
			<p class="soft facts">
				{#if otherName(profile)}<span>{profile.name}</span>{/if}
				<span>
					{profile.organization ? 'Organization, created' : 'Joined'}
					{formatDay(profile.made)}
				</span>
			</p>
			{#if profile.about}<p>{profile.about}</p>{/if}
			{#if profile.changeable}
				<p class="act">
					{#if profile.organization}
						<Button look="line" size="small" href="/~organization/{profile.name}">
							Organization settings
						</Button>
					{:else}
						<Button look="line" size="small" href="/~account">Edit your profile</Button>
					{/if}
				</p>
			{/if}
		</div>
	</div>
	{#if profile.banner}
		<img class="banner" src={pictureAt(profile.banner)} alt="" />
	{:else}
		<Picture repo={profile.name} />
	{/if}
</div>

<div class="columns">
	<section>
		<div class="top">
			<h2>Repositories</h2>
			{#if page.makes}
				<Button size="small" href="/~new-repository?owner={profile.name}">New repository</Button>
			{/if}
		</div>
		{#if repositories.length === 0}
			<p class="soft">{title} owns no repository yet.</p>
		{:else}
			<ul>
				{#each repositories as repo (repo.name)}
					<li class="repo">
						<Picture repo={repo.name} />
						<div>
							<h3>
								<a class="plain" href={href({ repo: repo.name, view: 'home' })}>
									{besideOwner(repo.name, profile.name)}
								</a>
								{#if repo.private}<span class="tag">Private</span>{/if}
							</h3>
							{#if repo.description}<p class="soft">{repo.description}</p>{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
		{#if page.next !== null}
			<p class="more">
				<Button look="line" href="/{profile.name}?after={encodeURIComponent(page.next)}" rel="next">
					More repositories
				</Button>
			</p>
		{/if}
	</section>
	<section>
		<h2>{profile.organization ? 'Members' : 'Organizations'}</h2>
		{#if profile.memberships.length === 0}
			<p class="soft">{profile.organization ? 'No one.' : 'None.'}</p>
		{:else}
			<ul>
				{#each profile.memberships as { name, displayName, owner } (name)}
					<li class="one">
						<Face {name} />
						<div>
							<a class="plain" href="/{name}"><b>{name}</b></a>
							{#if otherName({ name, displayName })}<p class="soft">{displayName}</p>{/if}
						</div>
						{#if owner}<span class="tag">Owner</span>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>

<style>
	.head {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 32rem);
		gap: var(--space-5);
		min-height: 10rem;
		margin-bottom: var(--space-6);
	}
	.banner {
		width: 100%;
		height: 100%;
		/* Its own height counts for nothing: the box is as tall as the words beside it. */
		min-height: 0;
		contain: size;
		object-fit: cover;
	}
	.naming {
		align-self: center;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: var(--space-5);
		padding: var(--space-3) 0;
		overflow-wrap: anywhere;
	}
	.words {
		display: grid;
		gap: var(--space-2);
	}
	h1 {
		font-size: 2.5rem;
	}
	.act {
		margin-top: var(--space-2);
	}
	.columns {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 21rem;
		gap: var(--space-6);
		align-items: start;
	}
	h2 {
		margin-bottom: var(--space-3);
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: start;
		gap: 0 var(--space-4);
	}
	.facts {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-4);
	}
	.more {
		margin-top: var(--space-4);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 2px solid var(--line);
	}
	li {
		display: grid;
		gap: var(--space-4);
		align-items: center;
		padding: var(--space-3) 0;
		border-bottom: 2px solid var(--line);
		overflow-wrap: anywhere;
	}
	.repo {
		grid-template-columns: 9rem minmax(0, 1fr);
	}
	.repo > :global(.picture) {
		height: 4.5rem;
	}
	.one {
		grid-template-columns: auto minmax(0, 1fr) auto;
	}
	@media (max-width: 60rem) {
		.columns {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 44rem) {
		.head {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: 5rem auto;
			gap: 0;
		}
		.naming {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-3);
		}
		.head > :global(.picture),
		.banner {
			order: -1;
		}
		.repo {
			grid-template-columns: 5rem minmax(0, 1fr);
		}
	}
</style>
