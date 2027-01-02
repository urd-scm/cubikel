<script lang="ts">
	import PictureForms from '#lib/components/PictureForms.svelte';
	import TextField from '#lib/components/TextField.svelte';
	import { relativeTime } from '#lib/format.ts';
	import Button from '#lib/ui/Button.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const problem = $derived(form && 'problem' in form ? form.problem : null);
	const done = $derived(form && 'done' in form ? form.done : null);
	const about = (of: string, field: string | null) =>
		problem?.form === of && problem.field === field ? problem.message : null;
</script>

<svelte:head>
	<title>Your account · Cubikel</title>
</svelte:head>

<h1>Your account</h1>

<div class="parts">
	<section>
		<h2>Profile</h2>
		<form method="POST" action="?/name">
			<p>
				You are <b>{data.me.name}</b>{data.me.admin ? ', an admin' : ''}. This name can't be
				changed. <a href="/{data.me.name}">See your profile</a>.
			</p>
			<TextField
				label="Display name"
				name="display-name"
				value={problem?.typed['display-name'] ?? data.me.displayName}
				hint="Without one, your name is shown."
				problem={about('name', 'display-name')}
				autocomplete="name"
				maxlength={64}
			/>
			<TextField
				label="About you"
				name="about"
				value={problem?.typed.about ?? data.about}
				hint="A line anyone can read on your profile"
				problem={about('name', 'about')}
				maxlength={160}
			/>
			<div class="act">
				<Button type="submit" look="line">Save the profile</Button>
				{#if done === 'name'}<p role="status">Saved.</p>{/if}
			</div>
		</form>
	</section>

	<section>
		<h2>Pictures</h2>
		<PictureForms
			name={data.me.name}
			picture={data.picture}
			banner={data.banner}
			{problem}
			done={form && 'message' in form ? form : null}
		/>
	</section>

	<section>
		<h2>Email</h2>
		<form method="POST" action="?/email">
			{#if data.me.email === '' && done !== 'email'}
				<p>
					Your account has no address yet. Give one: it will let you back in if you forget your
					password.
				</p>
			{/if}
			<TextField
				label="Email"
				name="email"
				type="email"
				value={problem?.typed.email ?? data.me.email}
				hint="Only you and the admins see it."
				problem={about('email', 'email')}
				autocomplete="email"
				maxlength={254}
				required
			/>
			<TextField
				label="Your password"
				name="current"
				id="email-current"
				type="password"
				problem={about('email', null)}
				autocomplete="current-password"
				required
			/>
			<div class="act">
				<Button type="submit" look="line">Save the address</Button>
				{#if done === 'email'}<p role="status">Saved.</p>{/if}
			</div>
		</form>
	</section>

	<section>
		<h2>Password</h2>
		<form method="POST" action="?/password">
			<input
				class="hidden"
				type="text"
				name="name"
				value={data.me.name}
				autocomplete="username"
				readonly
				tabindex="-1"
				aria-hidden="true"
			/>
			<TextField
				label="Current password"
				name="current"
				type="password"
				problem={about('password', null)}
				autocomplete="current-password"
				required
			/>
			<TextField
				label="New password"
				name="password"
				type="password"
				hint="12 characters or more"
				problem={about('password', 'password')}
				autocomplete="new-password"
				minlength={12}
				required
			/>
			<div class="act">
				<Button type="submit" look="line">Change the password</Button>
				{#if done === 'password'}
					<p role="status">Changed. Everywhere else, you are signed out.</p>
				{/if}
			</div>
		</form>
	</section>

	<section>
		<h2>Where you are signed in</h2>
		<ul class="list">
			{#each data.places as place (place.id)}
				<li>
					<div>
						<b>{place.browser}</b>
						<p class="soft">
							{#if place.current}This browser{:else}Last used {relativeTime(
									place.used,
									data.now
								)}{/if}, signed in {relativeTime(place.made, data.now)}
						</p>
					</div>
					{#if !place.current}
						<form method="POST" action="?/end">
							<input type="hidden" name="id" value={place.id} />
							<Button type="submit" look="line" size="small">Sign out there</Button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
</div>

<style>
	h1 {
		margin: var(--space-4) 0 var(--space-6);
	}
	.parts {
		display: grid;
		gap: var(--space-7);
	}
	section {
		display: grid;
		grid-template-columns: 16rem minmax(0, 34rem);
		gap: var(--space-4) var(--space-6);
	}
	section > form {
		display: grid;
		gap: var(--space-5);
	}
	.act {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3) var(--space-4);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-4);
		padding: var(--space-3) 0;
		border-bottom: 2px solid var(--line);
	}
	@media (max-width: 60rem) {
		section {
			grid-template-columns: minmax(0, 34rem);
		}
	}
</style>
