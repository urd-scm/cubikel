<script lang="ts">
	import TextField from '#lib/components/TextField.svelte';
	import { relativeTime } from '#lib/format.ts';
	import Button from '#lib/ui/Button.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import Who from '#lib/ui/Who.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const problem = $derived(form && 'problem' in form ? form.problem : null);
	const result = $derived(form && 'done' in form ? form : null);
</script>

<svelte:head>
	<title>People · Urd forge</title>
</svelte:head>

<h1>People</h1>

{#if result?.done || result?.link}
	<div class="told" role="status">
		{#if result.done}<p><b>{result.done}</b></p>{/if}
		{#if result.link}
			<label class="label">
				Give {result.link.name} this link to choose a password
				<span class="field"><input class="mono" value={result.link.url} readonly /></span>
				<small>It works once, for a day, and isn't shown again.</small>
			</label>
		{/if}
	</div>
{:else if problem && problem.form !== 'make'}
	<p class="problem" role="alert">{problem.message}</p>
{/if}

<div class="page">
	<div class="people">
		<ul>
			{#each data.people as person (person.name)}
				{const self = $derived(person.name === data.account?.name)}
				<li class={{ off: person.disabled !== null }}>
					<Who name={person.name} />
					<div class="names">
						<b>{person.name}</b>
						{#if person.displayName}<span class="soft">{person.displayName}</span>{/if}
						<p class="soft">
							{#if person.disabled !== null}
								Disabled {relativeTime(person.disabled, data.now)}
							{:else if !person.hasPassword}
								Has not chosen a password yet
							{:else}
								Joined {relativeTime(person.made, data.now)}
							{/if}
						</p>
					</div>
					{#if person.admin}<span class="tag">Admin</span>{/if}
					<div class="do">
						<form id="of-{person.name}" method="POST">
							<input type="hidden" name="name" value={person.name} />
						</form>
						<Menu id="do-{person.name}" short end name="Change {person.name}:" label="Change">
							{#if person.disabled === null}
								<button type="submit" form="of-{person.name}" formaction="?/link">
									Make a link for a new password
								</button>
							{/if}
							<button
								type="submit"
								form="of-{person.name}"
								formaction="?/admin"
								name="to"
								value={person.admin ? 'no' : 'yes'}
							>
								{person.admin ? 'Remove from the admins' : 'Make an admin'}
							</button>
							<hr />
							<button
								type="submit"
								class={{ stop: person.disabled === null }}
								form="of-{person.name}"
								formaction="?/disabled"
								name="to"
								value={person.disabled === null ? 'yes' : 'no'}
							>
								{person.disabled === null ? 'Disable' : 'Enable'}{self
									? ' your account'
									: ' the account'}
							</button>
						</Menu>
					</div>
				</li>
			{/each}
		</ul>
		{#if data.people.length === 0}<p class="soft">No one is after this name.</p>{/if}
		<p class="turns">
			{#if data.after !== null}<Button look="line" size="small" href="/~people">
					First page
				</Button>{/if}
			{#if data.more}
				<Button
					look="line"
					size="small"
					href="/~people?after={encodeURIComponent(data.people.at(-1)?.name ?? '')}"
				>
					Next page
				</Button>
			{/if}
		</p>
	</div>

	<aside>
		<section>
			<h2>Make an account</h2>
			<form method="POST" action="?/make">
				<TextField
					label="Name"
					name="name"
					id="new-name"
					value={problem?.typed.name ?? ''}
					hint="Lowercase letters, digits, dots, dashes and underscores"
					problem={problem?.form === 'make' ? problem.message : null}
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					maxlength={39}
					required
				/>
				<label class="pick"><input type="checkbox" name="admin" />An admin of this forge</label>
				<div><Button type="submit">Make the account</Button></div>
			</form>
		</section>
		<section>
			<h2>Who makes accounts</h2>
			<form method="POST" action="?/open">
				{#if data.fixed}
					<p>{data.open ? 'Anyone can make one.' : 'Only admins do.'}</p>
					<p class="soft">The configuration of this forge says it.</p>
				{:else}
					<div class="segments" role="group" aria-label="Who makes accounts">
						<button type="submit" name="to" value="anyone" aria-pressed={data.open}>Anyone</button>
						<button type="submit" name="to" value="admins" aria-pressed={!data.open}>
							Admins only
						</button>
					</div>
				{/if}
			</form>
		</section>
	</aside>
</div>

<style>
	h1 {
		margin: var(--space-4) 0 var(--space-5);
	}
	.told {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-4) var(--space-5) var(--space-5);
		margin-bottom: var(--space-5);
		background: var(--tint);
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
		margin-bottom: var(--space-5);
	}
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 20rem;
		gap: var(--space-6);
		align-items: start;
	}
	.people {
		min-width: 0;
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
	}
	.do {
		grid-column: 4;
	}
	.off > :global(.who),
	.off b {
		opacity: 0.5;
	}
	.names {
		overflow-wrap: anywhere;
	}
	.turns {
		display: flex;
		gap: var(--space-3);
		margin-top: var(--space-4);
	}
	aside,
	aside form,
	section {
		display: grid;
		gap: var(--space-4);
	}
	aside {
		gap: var(--space-6);
	}
	@media (max-width: 60rem) {
		.page {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 40rem) {
		li {
			gap: var(--space-3);
		}
	}
</style>
