<script lang="ts">
	import TextField from '#lib/components/TextField.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import Who from '#lib/ui/Who.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const { profile } = $derived(data);
	const problem = $derived(form && 'problem' in form ? form.problem : null);
	const done = $derived(form && 'done' in form ? form : null);
	const about = (of: string, field: string) =>
		problem?.form === of && problem.field === field ? problem.message : null;
</script>

<svelte:head>
	<title>Settings of {profile.name} · Urd forge</title>
</svelte:head>

<h1><a class="plain" href="/{profile.name}">{profile.displayName || profile.name}</a></h1>
<p class="soft">Settings of the organization {profile.name}</p>

<div class="parts">
	<section>
		<h2>Profile</h2>
		<form method="POST" action="?/profile">
			<TextField
				label="Display name"
				name="display-name"
				value={problem?.typed['display-name'] ?? profile.displayName}
				hint="Shown in place of its name. It can be empty."
				problem={about('profile', 'display-name')}
				autocomplete="off"
				maxlength={64}
			/>
			<TextField
				label="About"
				name="about"
				value={problem?.typed.about ?? profile.about}
				hint="A line anyone can read on its profile"
				problem={about('profile', 'about')}
				autocomplete="off"
				maxlength={160}
			/>
			<div class="act">
				<Button type="submit" look="line">Save the profile</Button>
				{#if done?.done === 'profile'}<p role="status">{done.message}</p>{/if}
			</div>
		</form>
	</section>

	<section>
		<div>
			<h2>Members</h2>
			<p class="soft">Owners change the organization and its members.</p>
		</div>
		<div class="members">
			{#if done?.done === 'member'}<p role="status">{done.message}</p>{/if}
			{#if problem?.form === 'member'}
				<p class="problem" role="alert">{problem.message}</p>
			{/if}
			<ul>
				{#each profile.memberships as { name, displayName, owner } (name)}
					{const self = $derived(name === data.account?.name)}
					<li>
						<Who {name} />
						<div>
							<a class="plain" href="/{name}"><b>{name}</b></a>
							{#if displayName}<p class="soft">{displayName}</p>{/if}
						</div>
						{#if owner}<span class="tag">Owner</span>{:else}<span></span>{/if}
						<div>
							<form id="of-{name}" method="POST">
								<input type="hidden" name="name" value={name} />
							</form>
							<Menu id="do-{name}" short end name="Change {name}:" label="Change">
								<button
									type="submit"
									form="of-{name}"
									formaction="?/member"
									name="to"
									value={owner ? 'member' : 'owner'}
								>
									{owner ? 'Remove from the owners' : 'Make an owner'}
								</button>
								<hr />
								<button type="submit" class="stop" form="of-{name}" formaction="?/remove">
									{self ? 'Leave the organization' : 'Remove from the organization'}
								</button>
							</Menu>
						</div>
					</li>
				{/each}
			</ul>
			<form class="add" method="POST" action="?/member">
				<input type="hidden" name="new" value="yes" />
				<TextField
					label="Add someone by their name on this forge"
					name="name"
					value={problem?.form === 'add' ? problem.typed.name : ''}
					problem={about('add', 'name')}
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					maxlength={39}
					required
				/>
				<div class="act">
					<Button type="submit" name="to" value="member" look="line">Add as a member</Button>
					<Button type="submit" name="to" value="owner" look="line">Add as an owner</Button>
				</div>
			</form>
		</div>
	</section>
</div>

<style>
	h1 {
		margin-top: var(--space-4);
		overflow-wrap: anywhere;
	}
	.parts {
		display: grid;
		gap: var(--space-7);
		margin-top: var(--space-6);
	}
	section {
		display: grid;
		grid-template-columns: 16rem minmax(0, 34rem);
		gap: var(--space-4) var(--space-6);
	}
	form:not([id]),
	.members {
		display: grid;
		gap: var(--space-5);
	}
	.act {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3) var(--space-4);
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 2px solid var(--line);
	}
	li {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto auto;
		gap: var(--space-4);
		align-items: center;
		padding: var(--space-3) 0;
		border-bottom: 2px solid var(--line);
		overflow-wrap: anywhere;
	}
	@media (max-width: 60rem) {
		section {
			grid-template-columns: minmax(0, 34rem);
		}
	}
	@media (max-width: 40rem) {
		li {
			gap: var(--space-3);
		}
	}
</style>
