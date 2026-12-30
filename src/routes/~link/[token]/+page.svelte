<script lang="ts">
	import AccountPage from '#lib/components/AccountPage.svelte';
	import TextField from '#lib/components/TextField.svelte';
	import Button from '#lib/ui/Button.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const problem = $derived(form?.problem);
</script>

<AccountPage
	title="Choose your password"
	problem={problem?.field === null ? problem.message : null}
>
	<p>For the account <b>{data.name}</b>. You sign in with this name and the password you choose.</p>
	<form method="POST">
		<!-- For password managers, which keep it with the password. -->
		<input
			class="hidden"
			type="text"
			name="name"
			value={data.name}
			autocomplete="username"
			readonly
			tabindex="-1"
			aria-hidden="true"
		/>
		<TextField
			label="Password"
			name="password"
			type="password"
			hint="12 characters or more"
			problem={problem?.field === 'password' ? problem.message : null}
			autocomplete="new-password"
			minlength={12}
			required
		/>
		<Button type="submit">Choose this password</Button>
	</form>
</AccountPage>
