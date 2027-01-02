<script lang="ts">
	import TextField from '#lib/components/TextField.svelte';
	import { relativeTime } from '#lib/format.ts';
	import { otherName } from '#lib/people.ts';
	import Button from '#lib/ui/Button.svelte';
	import Menu from '#lib/ui/Menu.svelte';
	import Face from '#lib/components/Face.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const problem = $derived(form && 'problem' in form ? form.problem : null);
	const result = $derived(form && 'done' in form ? form : null);
</script>

<svelte:head>
	<title>People · Admin settings · Cubikel</title>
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
					<Face name={person.name} />
					<div class="names">
						<a class="plain" href="/{person.name}"><b>{person.name}</b></a>
						{#if otherName(person)}<span class="soft">{person.displayName}</span>{/if}
						<p class="soft">{person.email || 'No email address yet'}</p>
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
			{#if data.after !== null}<Button look="line" size="small" href="/~admin/people">
					First page
				</Button>{/if}
			{#if data.more}
				<Button
					look="line"
					size="small"
					href="/~admin/people?after={encodeURIComponent(data.people.at(-1)?.name ?? '')}"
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
					problem={problem?.form === 'make' && problem.field !== 'email' ? problem.message : null}
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					maxlength={39}
					required
				/>
				<TextField
					label="Email"
					name="email"
					type="email"
					value={problem?.typed.email ?? ''}
					problem={problem?.form === 'make' && problem.field === 'email' ? problem.message : null}
					autocomplete="off"
					maxlength={254}
					required
				/>
				<label class="pick"><input type="checkbox" name="admin" />An admin of this forge</label>
				<div><Button type="submit">Make the account</Button></div>
			</form>
		</section>
	</aside>
</div>

<style>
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
		grid-template-columns: minmax(0, 1fr) 17rem;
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
	@media (max-width: 75rem) {
		.page {
			grid-template-columns: minmax(0, 1fr);
		}
		/* Before the list, which may be long. */
		aside {
			order: -1;
			max-width: 26rem;
		}
	}
	@media (max-width: 40rem) {
		li {
			gap: var(--space-3);
		}
	}
</style>
