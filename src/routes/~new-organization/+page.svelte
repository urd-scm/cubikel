<script lang="ts">
	import AccountPage from '#lib/components/AccountPage.svelte';
	import TextField from '#lib/components/TextField.svelte';
	import Button from '#lib/ui/Button.svelte';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
	const problem = $derived(form?.problem ?? null);
	const about = (field: string) => (problem?.field === field ? problem.message : null);
</script>

<AccountPage title="New organization" problem={problem?.field === null ? problem.message : null}>
	<p>An organization owns repositories together with its members. You are its first owner.</p>
	<form method="POST">
		<TextField
			label="Name"
			name="name"
			value={problem?.typed.name ?? ''}
			hint="Lowercase letters, digits, dots, dashes and underscores. It can't be changed later."
			problem={about('name')}
			autocomplete="off"
			autocapitalize="none"
			spellcheck="false"
			maxlength={39}
			required
		/>
		<TextField
			label="Display name"
			name="display-name"
			value={problem?.typed['display-name'] ?? ''}
			hint="Shown in place of its name. It can be empty."
			problem={about('display-name')}
			autocomplete="off"
			maxlength={64}
		/>
		<div><Button type="submit">Make the organization</Button></div>
	</form>
</AccountPage>
