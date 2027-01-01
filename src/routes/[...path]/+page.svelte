<script lang="ts">
	import AskView from '#lib/views/AskView.svelte';
	import BlobView from '#lib/views/BlobView.svelte';
	import ChangesetPageView from '#lib/views/ChangesetPageView.svelte';
	import ContributorsView from '#lib/views/ContributorsView.svelte';
	import HomeView from '#lib/views/HomeView.svelte';
	import LogView from '#lib/views/LogView.svelte';
	import NamesView from '#lib/views/NamesView.svelte';
	import ProfileView from '#lib/views/ProfileView.svelte';
	import ReviewsView from '#lib/views/ReviewsView.svelte';
	import ReviewView from '#lib/views/ReviewView.svelte';
	import SettingsView from '#lib/views/SettingsView.svelte';
	import TreeView from '#lib/views/TreeView.svelte';
	import WorkspacesView from '#lib/views/WorkspacesView.svelte';
	import WorkspaceView from '#lib/views/WorkspaceView.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

{#if data.page.kind === 'home'}
	<HomeView page={data.page} description={data.description} now={data.now} />
{:else if data.page.kind === 'tree'}
	<TreeView page={data.page} description={data.description} now={data.now} />
{:else if data.page.kind === 'blob'}
	<BlobView page={data.page} description={data.description} now={data.now} />
{:else if data.page.kind === 'log'}
	<LogView page={data.page} description={data.description} now={data.now} />
{:else if data.page.kind === 'changeset'}
	<ChangesetPageView page={data.page} description={data.description} now={data.now} />
{:else if data.page.kind === 'profile'}
	<ProfileView page={data.page} />
{:else if data.page.kind === 'reviews'}
	<ReviewsView page={data.page} description={data.description} now={data.now} />
{:else if data.page.kind === 'review'}
	<ReviewView
		page={data.page}
		description={data.description}
		now={data.now}
		problem={form?.problem ?? null}
	/>
{:else if data.page.kind === 'ask'}
	<AskView
		page={data.page}
		description={data.description}
		now={data.now}
		problem={form?.problem ?? null}
	/>
{:else if data.page.kind === 'workspaces'}
	<WorkspacesView page={data.page} description={data.description} now={data.now} />
{:else if data.page.kind === 'contributors'}
	<ContributorsView page={data.page} description={data.description} />
{:else if data.page.kind === 'workspace'}
	<WorkspaceView
		page={data.page}
		description={data.description}
		now={data.now}
		problem={form?.problem ?? null}
	/>
{:else if data.page.kind === 'settings'}
	<SettingsView page={data.page} problem={form?.problem ?? null} />
{:else}
	<NamesView page={data.page} description={data.description} now={data.now} />
{/if}
