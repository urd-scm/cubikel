<script lang="ts">
	import AccountPage from '#lib/components/AccountPage.svelte';
	import ReadsField from '#lib/components/ReadsField.svelte';
	import TextField from '#lib/components/TextField.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Icon from '#lib/ui/Icon.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const problem = $derived(form?.problem ?? null);
	const about = (field: string) => (problem?.field === field ? problem.message : null);
	const owner = $derived(problem?.typed.owner ?? data.owner);
</script>

<AccountPage title="New repository" problem={problem?.field === null ? problem.message : null}>
	<form method="POST">
		<label class="label">
			Owner
			<span class="field">
				<select name="owner" id="owner">
					{#each data.owners as name (name)}
						<option value={name} selected={name === owner}>{name}</option>
					{/each}
				</select>
				<Icon name="down" />
			</span>
		</label>
		<TextField
			label="Name"
			name="name"
			value={problem?.typed.name ?? ''}
			hint="Lowercase letters, digits, dots, dashes and underscores. It can be changed later."
			problem={about('name')}
			autocomplete="off"
			autocapitalize="none"
			spellcheck="false"
			maxlength={64}
			required
		/>
		<TextField
			label="Description"
			name="about"
			value={problem?.typed.about ?? ''}
			hint="A line about it. It can be empty."
			problem={about('about')}
			autocomplete="off"
			maxlength={160}
		/>
		<ReadsField reads={problem?.typed.reads === 'owner' ? 'owner' : 'anyone'} />
		<div><Button type="submit">Make the repository</Button></div>
	</form>
</AccountPage>
