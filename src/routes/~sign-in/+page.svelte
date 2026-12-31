<script lang="ts">
	import AccountPage from '#lib/components/AccountPage.svelte';
	import TextField from '#lib/components/TextField.svelte';
	import Button from '#lib/ui/Button.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	// Refused once, the address no longer says where to go back.
	const back = $derived(form?.problem.typed.back ?? data.back);
	const query = $derived(back === '/' ? '' : `?back=${encodeURIComponent(back)}`);
</script>

<AccountPage title="Sign in" logo problem={form?.problem.message}>
	<form method="POST" action="?/in">
		<input type="hidden" name="back" value={back} />
		<TextField
			label="Name"
			name="name"
			value={form?.problem.typed.name ?? ''}
			autocomplete="username"
			autocapitalize="none"
			spellcheck="false"
			required
		/>
		<TextField
			label="Password"
			name="password"
			type="password"
			autocomplete="current-password"
			required
		/>
		<Button type="submit">Sign in</Button>
	</form>
	{#if data.open}
		<p>No account yet? <a href="/~sign-up{query}">Make one</a>.</p>
	{:else}
		<p class="soft">Only an admin makes accounts on this forge.</p>
	{/if}
	<p class="soft">Lost your password? An admin can give you a link to choose another.</p>
</AccountPage>
