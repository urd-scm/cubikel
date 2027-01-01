<!--
	What a review still needs to land: its changes with their approvals, the checks, the open
	threads, and the two things to do about it. Shown while the review is open, for its latest
	version only: no one approves or lands what they didn't read.
-->
<script lang="ts">
	import { plural } from '#lib/format.ts';
	import { approvedOf, type LandingView, type VouchView } from '#lib/landing.ts';
	import { href } from '#lib/paths.ts';
	import type { Problem } from '#lib/server/accounts.ts';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import ModelSign from './ModelSign.svelte';
	import { modelName } from '#lib/models.ts';
	import When from './When.svelte';

	let {
		repo,
		onto,
		workspace,
		extra,
		landing,
		openThreads,
		now,
		problem = null
	}: {
		repo: string;
		onto: string;
		workspace: string;
		/** How many attachments go with the workspace: the ones that aren't plans. */
		extra: number;
		landing: LandingView;
		openThreads: number;
		now: number;
		/** Why approving or landing was refused. */
		problem?: Problem | null;
	} = $props();
	const { needing, done } = $derived(approvedOf(landing));
	const left = $derived(landing.changes.filter((change) => !change.approved));
</script>

{#snippet vouch(of: VouchView)}
	<li class={{ off: of.discounted !== null }}>
		{#if of.model === null}<span class="mark person" aria-hidden="true"></span>{:else}<ModelSign
				model={of.model}
				small
			/>{/if}
		<span>
			<a class="plain" href="/{of.by}">{of.by}</a>{#if of.model !== null}, with {modelName(
					of.model
				)}{/if}
			<span class="soft"><When at={of.made} {now} /></span>
			{#if of.discounted !== null}
				<span class="soft">Not counted: {of.discounted}.</span>
			{/if}
		</span>
	</li>
{/snippet}

<section class="landing" aria-labelledby="to-land">
	<h3 id="to-land" class="hidden">To land</h3>
	{#if landing.landable}
		<form method="POST" action="?/land">
			<input type="hidden" name="version" value={landing.version} />
			<Button type="submit" look="main" size="large">
				Land on {onto}<Icon name="land" />
			</Button>
			<label class="pick small">
				<input type="checkbox" name="delete-workspace" value="yes" />
				<span>Then delete the workspace {workspace}</span>
			</label>
			{#if extra > 0}
				<p class="soft">Its plans stay on the change. The rest attached to it is deleted too.</p>
			{/if}
			{#if landing.squash && landing.changes.length > 1}
				<p class="soft">The changes land as one.</p>
			{/if}
		</form>
	{/if}
	{#if problem}<p class="problem" role="alert">{problem.message}</p>{/if}

	<ul class="needs">
		{#if needing > 0}
			<li class={{ done: done === needing }}>
				{#if done === needing}Every change has its approvals
				{:else}{done} of {plural(needing, 'change')}
					{done === 1 ? 'has its' : 'have their'} approvals{/if}
			</li>
		{/if}
		{#each landing.checks as check (`${check.kind} ${check.by} ${check.model}`)}
			<li class={{ done: check.discounted === null }}>
				<span>
					{check.kind} passed
					<span class="soft">
						by {check.by}
						<When at={check.made} {now} />{#if check.discounted !== null}, not counted: {check.discounted}{/if}
					</span>
				</span>
			</li>
		{/each}
		{#if landing.tested !== null}
			<li>
				<span>
					<code>{landing.tested}</code> must pass on what {onto} would become, checked when landing
				</span>
			</li>
		{/if}
		{#if needing === 0 && landing.tested === null}
			<li class="done">{onto} asks for no approval and no check</li>
		{/if}
		{#if openThreads > 0}
			<li>
				<span>
					{plural(openThreads, 'thread')} still open
					<span class="soft">(landing doesn't wait for them)</span>
				</span>
			</li>
		{/if}
	</ul>

	<form method="POST" action="?/approve">
		<input type="hidden" name="version" value={landing.version} />
		<h4>Approvals</h4>
		<ol class="changes">
			{#each landing.changes as change (change.id)}
				<li>
					{#if landing.approvable && !change.approved}
						<label class="pick">
							<input type="checkbox" name="change" value={change.id} checked />
							<span>{change.summary || '(no message)'}</span>
						</label>
					{:else}
						<a class="plain name" href={href({ repo, view: 'changeset', rev: change.rev })}>
							{change.summary || '(no message)'}
						</a>
					{/if}
					{#if change.needed > 0}
						<span class={['tag', change.counted >= change.needed && 'work']}>
							{change.counted} of {plural(change.needed, 'approval')}
						</span>
					{/if}
					{#if change.approvals.length > 0}
						<ul class="vouches">
							{#each change.approvals as approval, n (n)}{@render vouch(approval)}{/each}
						</ul>
					{/if}
					{#if landing.approvable && change.approved}
						<Button
							type="submit"
							look="quiet"
							size="small"
							formaction="?/withdraw"
							name="withdrawn"
							value={change.id}
							aria-label="Take back my approval of {change.summary}"
						>
							Take back my approval
						</Button>
					{/if}
				</li>
			{/each}
		</ol>
		{#if landing.more}
			<p class="soft">Only the latest {landing.changes.length} changes are listed.</p>
		{/if}
		{#if landing.approvable && left.length > 0}
			<Button type="submit" look={landing.landable ? 'line' : 'plain'}>
				Approve<Icon name="check" />
			</Button>
		{/if}
	</form>
</section>

<style>
	.landing,
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-4);
	}
	/* A ref may have a long name. */
	form :global(.btn.lg) {
		white-space: normal;
		overflow-wrap: anywhere;
		height: auto;
	}
	h4 {
		font-size: 1.15rem;
		margin: 0;
	}
	ul,
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--space-2);
	}
	/* An empty box, ticked once it is there. */
	.needs li {
		display: grid;
		grid-template-columns: 1.4rem minmax(0, 1fr);
		gap: 0.65rem;
		overflow-wrap: anywhere;
	}
	.needs li::before {
		content: '';
		width: 1.4rem;
		height: 1.4rem;
		border: 2px solid var(--edge);
	}
	.needs .done::before {
		border: 0;
		background: var(--work)
			url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='white' stroke-width='2.6'%3E%3Cpath d='M3.500 8l3 3 6-6.500'/%3E%3C/svg%3E")
			center / 100% no-repeat;
	}
	.changes {
		gap: 0;
		border-top: 2px solid var(--line);
	}
	.changes > li {
		padding: var(--space-3) 0;
		border-bottom: 2px solid var(--line);
		display: grid;
		justify-items: start;
		gap: var(--space-2);
	}
	.name,
	.pick {
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.vouches li {
		display: flex;
		gap: var(--space-2);
		align-items: baseline;
		font-size: var(--small);
	}
	.vouches .off {
		color: var(--soft);
	}
	/* The signs of who gave it: a ring for a person, a diamond for an agent. */
	.mark {
		flex: none;
		width: 0.7rem;
		height: 0.7rem;
	}
	.person {
		border: 3px solid var(--text);
		border-radius: 50%;
	}
	.off .person {
		border-color: var(--soft);
	}
	.off :global(.model) {
		background: var(--soft);
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
	}
</style>
