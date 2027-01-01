<!-- A changeset: who made it, when and why, its parents, and its diff, page by page. -->
<script lang="ts">
	import Attachments from '#lib/components/Attachments.svelte';
	import Diff from '#lib/components/Diff.svelte';
	import ModelSign from '#lib/components/ModelSign.svelte';
	import RepoHeader from '#lib/components/RepoHeader.svelte';
	import Time from '#lib/components/Time.svelte';
	import { formatTime, plural, shortId } from '#lib/format.ts';
	import { href, readRevision, revisionIn } from '#lib/paths.ts';
	import type { ChangesetPage } from '#lib/server/pages.ts';

	let { page, description, now }: { page: ChangesetPage; description: string; now: number } =
		$props();
	const c = $derived(page.changeset);
	const diff = $derived(page.diff);
	const self = $derived(href({ repo: page.repo, view: 'changeset', rev: c.rev }));
	const body = $derived(
		c.message
			.trim()
			.slice(c.message.trim().indexOf(c.summary) + c.summary.length)
			.trim()
	);
	const sameCommitter = $derived(
		c.committer.name === c.author.name &&
			c.committer.email === c.author.email &&
			c.committer.seconds === c.author.seconds
	);
</script>

<svelte:head>
	<title>{c.summary || shortId(c.id)} · {page.repo} · Cubikel</title>
</svelte:head>

<RepoHeader repo={page.repo} {description} tab="history" rev={c.rev} />

<article class="changeset">
	<header>
		<h2 class="written">{c.summary || '(no message)'}</h2>
		{#if body}<pre class="body">{body}</pre>{/if}
		<dl class="facts">
			<div>
				<dt>Author</dt>
				<dd>
					<span>{c.author.name}</span>
					<span class="soft">&lt;{c.author.email}&gt;</span>
					<Time person={c.author} {now} />
					<span class="soft">
						{formatTime({
							seconds: BigInt(c.author.seconds),
							offsetMinutes: c.author.offsetMinutes
						})}
					</span>
				</dd>
			</div>
			{#if c.agent}
				<div>
					<dt>Agent</dt>
					<dd>
						<ModelSign model={c.agent.model} small />
						<span>{c.agent.name}</span>
						{#if c.agent.program}<span class="soft">{c.agent.program}</span>{/if}
						{#if c.agent.id}<span class="soft">id {c.agent.id}</span>{/if}
					</dd>
				</div>
			{/if}
			{#if !sameCommitter}
				<div>
					<dt>Committer</dt>
					<dd>
						<span>{c.committer.name}</span>
						<span class="soft">&lt;{c.committer.email}&gt;</span>
						<Time person={c.committer} {now} />
					</dd>
				</div>
			{/if}
			<div>
				<dt>Id</dt>
				<dd><span class="mono id">{c.id}</span></dd>
			</div>
			<div>
				<dt>{c.parents.length === 1 ? 'Parent' : 'Parents'}</dt>
				<dd>
					{#each c.parents as p, i (p)}
						<a
							class="mono"
							href={href({
								repo: page.repo,
								view: 'changeset',
								rev: revisionIn(readRevision(c.rev).workspace, p)
							})}
						>
							{shortId(p)}
						</a>{#if i === 0 && c.parents.length > 1}<span class="soft"> (first)</span>{/if}
					{:else}
						<span class="soft">None: the first changeset of its history.</span>
					{/each}
				</dd>
			</div>
			<div>
				<dt>Files</dt>
				<dd>
					{plural(c.files.added + c.files.modified + c.files.removed, 'file')} changed:
					{c.files.added} added, {c.files.modified} modified, {c.files.removed} removed.
					<a href={href({ repo: page.repo, view: 'tree', rev: c.rev, path: '' })}>
						Browse the files at this changeset
					</a>
				</dd>
			</div>
		</dl>
	</header>

	<Attachments attachments={page.attachments} {now} />
	<Diff repo={page.repo} changeset={c.rev} {diff} {self}>
		{#if diff.from && diff.fromRev}
			Changes against {c.parents.length > 1 ? 'its first parent' : 'its parent'}
			<a class="mono" href={href({ repo: page.repo, view: 'changeset', rev: diff.fromRev })}>
				{shortId(diff.from)}
			</a>
		{:else}
			Every file, added
		{/if}
	</Diff>
</article>

<style>
	.changeset > header {
		margin-bottom: var(--space-6);
	}
	header h2 {
		font-size: 1.9rem;
	}
	.body {
		font: inherit;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		margin: var(--space-3) 0 0;
		max-width: 46rem;
	}
	.facts {
		margin: var(--space-5) 0 0;
		border-top: 2px solid var(--line);
	}
	.facts div {
		display: grid;
		grid-template-columns: 6.5rem minmax(0, 1fr);
		gap: var(--space-3);
		padding: var(--space-2) 0;
		border-bottom: 2px solid var(--line);
	}
	dt {
		color: var(--soft);
	}
	dd {
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-3);
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.id {
		user-select: all;
	}
	@media (max-width: 40rem) {
		.facts div {
			grid-template-columns: minmax(0, 1fr);
			gap: 0;
		}
	}
</style>
