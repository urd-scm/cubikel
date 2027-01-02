<script lang="ts">
	import AccountPage from '#lib/components/AccountPage.svelte';
	import TextField from '#lib/components/TextField.svelte';
	import Button from '#lib/ui/Button.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const problem = $derived(form?.problem);
	const about = (name: string) => (problem?.field === name ? problem.message : null);
</script>

<AccountPage
	title={data.first ? 'Make the first account' : 'Make an account'}
	problem={problem?.field === null ? problem.message : null}
>
	{#if !data.open}
		<p>Only an admin of this forge makes accounts. Ask one for yours.</p>
		<p><Button look="line" href="/~sign-in">Sign in</Button></p>
	{:else}
		{#if data.first}
			<p>
				This account will be the admin of this forge. The code is in what its backend printed when
				it started.
			</p>
		{/if}
		<form method="POST">
			<input type="hidden" name="back" value={problem?.typed.back ?? data.back} />
			{#if data.first}
				<TextField
					label="Code"
					name="code"
					value={problem?.typed.code ?? ''}
					problem={about('code')}
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					required
				/>
			{/if}
			<TextField
				label="Name"
				name="name"
				value={problem?.typed.name ?? ''}
				hint="Lowercase letters, digits, dots, dashes and underscores. It can't be changed later."
				problem={about('name')}
				autocomplete="username"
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
				hint="Only you and the admins see it."
				problem={about('email')}
				autocomplete="email"
				maxlength={254}
				required
			/>
			<TextField
				label="Password"
				name="password"
				type="password"
				hint="12 characters or more"
				problem={about('password')}
				autocomplete="new-password"
				minlength={12}
				required
			/>
			<Button type="submit">Make the account</Button>
		</form>
		{#if !data.first}
			<p>You have an account? <a href="/~sign-in">Sign in</a>.</p>
		{/if}
	{/if}
</AccountPage>
