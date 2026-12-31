<!-- Asking for a review: which workspace, then what to say of it. -->
<script lang="ts">
	import Rail from '#lib/components/Rail.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import TextField from '#lib/components/TextField.svelte';
	import When from '#lib/components/When.svelte';
	import { plural } from '#lib/format.ts';
	import { href } from '#lib/paths.ts';
	import type { Problem } from '#lib/server/accounts.ts';
	import type { AskPage } from '#lib/server/reviews.ts';
	import Button from '#lib/ui/Button.svelte';
	import Empty from '#lib/ui/Empty.svelte';

	let {
		page,
		description,
		now,
		problem
	}: { page: AskPage; description: string; now: number; problem: Problem | null } = $props();
	const { repo, chosen } = $derived(page);
	const self = $derived(href({ repo, view: 'ask' }));
	const about = (field: string) => (problem?.field === field ? problem.message : null);
</script>

<svelte:head>
	<title>Ask for a review · {repo} · Urd forge</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<RepoHeader {repo} {description} tab="reviews" />

<h2>Ask for a review</h2>
{#if chosen}
	<p class="intro">
		Of the workspace <strong>{chosen.name}</strong>, to land onto {chosen.onto}.
		<a href={self}>Choose another</a>
	</p>
	{#if problem && problem.field === null}<p class="problem" role="alert">{problem.message}</p>{/if}
	{#if chosen.changes.length > 0}
		<form method="POST" action="?/ask&workspace={encodeURIComponent(chosen.name)}">
			<input type="hidden" name="workspace" value={chosen.name} />
			<TextField
				label="Title"
				name="title"
				value={problem?.typed.title ?? chosen.title}
				problem={about('title')}
				autocomplete="off"
				maxlength={200}
				required
			/>
			<label class="label">
				Message
				<span class={['field', { wrong: about('message') }]}>
					<textarea name="message" id="message" rows="8" aria-describedby="message-about"
						>{problem?.typed.message ?? ''}</textarea
					>
				</span>
				<small id="message-about" class={{ bad: about('message') }}>
					{about('message') ?? 'What to know before reading. Markdown works, and it can be empty.'}
				</small>
			</label>
			<div><Button type="submit">Ask for the review</Button></div>
		</form>
		<h3>{plural(chosen.changes.length, 'change')}</h3>
		<Rail {repo} changesets={chosen.changes} {now} />
	{:else}
		<Empty title="Nothing to review yet">
			<p>{chosen.name} has no change that {chosen.onto} doesn't have.</p>
		</Empty>
	{/if}
{:else if page.workspaces.length > 0}
	<p class="intro">Which of your workspaces?</p>
	<ul>
		{#each page.workspaces as workspace (workspace.name)}
			<li>
				<a href="{self}?workspace={encodeURIComponent(workspace.name)}">{workspace.name}</a>
				{#if workspace.moved > 0}
					<span class="soft">changed <When at={workspace.moved} {now} /></span>
				{/if}
			</li>
		{/each}
	</ul>
	{#if page.more}<p class="soft">Only your first {page.workspaces.length} are here.</p>{/if}
{:else}
	<Empty title="You have no workspace here">
		<p>
			Work in one with <code>urd</code>, under the name of your account, then come back to ask for
			its review.
		</p>
	</Empty>
{/if}

<style>
	h2 {
		font-size: 1.9rem;
	}
	h3 {
		font-size: 1.5rem;
		margin: var(--space-6) 0 var(--space-3);
	}
	.intro {
		margin: var(--space-2) 0 var(--space-5);
	}
	form {
		display: grid;
		gap: var(--space-5);
		max-width: 44rem;
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
		margin-bottom: var(--space-4);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--space-1) var(--space-4);
		padding: var(--space-3) 0;
		border-bottom: 2px solid var(--line);
		overflow-wrap: anywhere;
	}
</style>
