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
	import When from './When.svelte';

	let {
		repo,
		onto,
		landing,
		openThreads,
		now,
		problem = null
	}: {
		repo: string;
		onto: string;
		landing: LandingView;
		openThreads: number;
		now: number;
		/** Why approving or landing was refused. */
		problem?: Problem | null;
	} = $props();
	const { needing, done } = $derived(approvedOf(landing));
	const left = $derived(landing.changes.filter((change) => !change.approved));
	const count = $derived(landing.more ? 'the changes' : plural(landing.changes.length, 'change'));
</script>

{#snippet vouch(of: VouchView, name: string | null)}
	<li class={{ off: of.discounted !== null }}>
		<span class={['mark', of.agent === null ? 'person' : 'agent']} aria-hidden="true"></span>
		<span>
			{#if name}{name} passed, by{/if}
			<a class="plain" href="/{of.by}">{of.by}</a>{#if of.agent !== null}'s agent, {of.agent}{/if}
			<span class="soft"><When at={of.made} {now} /></span>
			{#if of.discounted !== null}
				<span class="soft">Not counted: {of.discounted}.</span>
			{/if}
		</span>
	</li>
{/snippet}

<section class="landing" aria-labelledby="to-land">
	<h3 id="to-land">To land</h3>
	{#if problem}<p class="problem" role="alert">{problem.message}</p>{/if}

	<ul class="needs">
		{#if needing > 0}
			<li class={{ done: done === needing }}>
				{#if done === needing}Every change has its approvals.
				{:else}{done} of {plural(needing, 'change')}
					{done === 1 ? 'has its' : 'have their'} approvals.{/if}
			</li>
		{/if}
		{#if landing.tested !== null}
			<li>
				<code>{landing.tested}</code> must pass on what {onto} would become. It is checked when landing.
			</li>
		{/if}
		{#if openThreads > 0}
			<li>{plural(openThreads, 'thread')} still open. Landing doesn't wait for them.</li>
		{/if}
		{#if needing === 0 && landing.tested === null}
			<li class="done">{onto} asks for no approval and no check.</li>
		{/if}
	</ul>
	{#if landing.checks.length > 0}
		<ul class="vouches">
			{#each landing.checks as check (`${check.kind} ${check.by} ${check.agent}`)}
				{@render vouch(check, check.kind)}
			{/each}
		</ul>
	{/if}

	<form method="POST" action="?/approve" id="approving">
		<input type="hidden" name="version" value={landing.version} />
		<ol class="changes">
			{#each landing.changes as change (change.id)}
				<li>
					<div class="change">
						{#if landing.approvable && !change.approved}
							<label class="pick">
								<input type="checkbox" name="change" value={change.id} checked />
								<span>{change.summary || '(no message)'}</span>
							</label>
						{:else}
							<a class="plain" href={href({ repo, view: 'changeset', rev: change.id })}>
								{change.summary || '(no message)'}
							</a>
						{/if}
						{#if change.needed > 0}
							<span class={['tag', change.counted >= change.needed && 'work']}>
								{change.counted} of {plural(change.needed, 'approval')}
							</span>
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
					</div>
					{#if change.approvals.length > 0}
						<ul class="vouches">
							{#each change.approvals as approval, n (n)}{@render vouch(approval, null)}{/each}
						</ul>
					{/if}
				</li>
			{/each}
		</ol>
	</form>
	{#if landing.more}
		<p class="soft">Only the latest {landing.changes.length} changes are listed.</p>
	{/if}

	{#if (landing.approvable && left.length > 0) || landing.landable}
		<div class="do">
			{#if landing.approvable && left.length > 0}
				<!-- Outside its form, to stand beside the other. -->
				<Button type="submit" form="approving" look={landing.landable ? 'line' : 'plain'}>
					Approve
				</Button>
			{/if}
			{#if landing.landable}
				<form method="POST" action="?/land">
					<input type="hidden" name="version" value={landing.version} />
					<Button type="submit" look="main">
						Land {count} onto {onto}{landing.squash && landing.changes.length > 1 ? ', as one' : ''}
					</Button>
				</form>
			{/if}
		</div>
	{/if}
</section>

<style>
	.landing {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-4);
		border: 4px solid var(--edge);
		padding: var(--space-5);
		margin-bottom: var(--space-6);
	}
	h3 {
		font-size: 1.5rem;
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
	/* An empty square, full once it is there. */
	.needs li {
		position: relative;
		padding-left: 1.6rem;
	}
	.needs li::before {
		content: '';
		position: absolute;
		left: 0;
		top: 0.35em;
		width: 0.85rem;
		height: 0.85rem;
		border: 3px solid var(--edge);
	}
	.needs .done::before {
		background: var(--work);
	}
	.changes {
		gap: 0;
		border-top: 2px solid var(--line);
	}
	.changes > li {
		padding: var(--space-3) 0;
		border-bottom: 2px solid var(--line);
		display: grid;
		gap: var(--space-2);
	}
	.change {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-4);
	}
	.change > :first-child {
		flex: 1 1 16rem;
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
	.agent {
		background: var(--work);
		transform: rotate(45deg) scale(0.8);
	}
	.off .person {
		border-color: var(--soft);
	}
	.off .agent {
		background: var(--soft);
	}
	.do {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
	}
	.problem {
		color: var(--bad);
		font-weight: 600;
		margin: 0;
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
	}
	@media (max-width: 40rem) {
		.landing {
			padding: var(--space-4);
		}
	}
</style>
