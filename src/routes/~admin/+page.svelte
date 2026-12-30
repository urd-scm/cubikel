<script lang="ts">
	import Events from '#lib/components/Events.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const { counts } = $derived(data);
</script>

<svelte:head>
	<title>Admin settings · Urd forge</title>
</svelte:head>

<h1>Overview</h1>

<dl>
	<div>
		<dt>People</dt>
		<dd>
			<a class="plain" href="/~admin/people">{counts.accounts}</a>
			<p class="soft">
				{counts.admins}
				{counts.admins === 1 ? 'admin' : 'admins'}{#if counts.waiting > 0}, {counts.waiting} without a
					password yet{/if}{#if counts.disabled > 0}, {counts.disabled} disabled{/if}
			</p>
		</dd>
	</div>
	<div>
		<dt>Repositories</dt>
		<dd>
			<a class="plain" href="/~admin/repositories">{data.shown}</a>
			<p class="soft">Listed in the configuration</p>
		</dd>
	</div>
	<div>
		<dt>New accounts</dt>
		<dd>
			<a class="plain" href="/~admin/settings">{data.open ? 'Open' : 'Closed'}</a>
			<p class="soft">{data.open ? 'Anyone can make one' : 'Only admins make them'}</p>
		</dd>
	</div>
</dl>

<h2>Latest changes</h2>
<Events events={data.latest} now={data.now} />

<style>
	dl {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--space-5);
		margin: 0 0 var(--space-6);
	}
	dl > div {
		border-top: 4px solid var(--edge);
		padding-top: var(--space-3);
	}
	dt {
		font-weight: 600;
	}
	dd {
		margin: 0;
	}
	dd a {
		display: inline-block;
		font-size: 2rem;
		font-weight: 700;
		line-height: 1.3;
	}
	h2 {
		margin-bottom: var(--space-3);
	}
	@media (max-width: 40rem) {
		dl {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
