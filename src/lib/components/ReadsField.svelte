<!-- Who reads a repository: anyone, or its owner alone. -->
<script lang="ts">
	let { reads, organization = false }: { reads: 'anyone' | 'owner'; organization?: boolean } =
		$props();
</script>

<fieldset>
	<legend>Who reads it</legend>
	<label class="pick">
		<input type="radio" name="reads" value="anyone" checked={reads === 'anyone'} />
		<span>
			<b>Public</b>
			<small>Anyone reads and clones it, even without an account.</small>
		</span>
	</label>
	<label class="pick">
		<input type="radio" name="reads" value="owner" checked={reads === 'owner'} />
		<span>
			<b>Private</b>
			<small>
				{organization ? 'The members of the organization read it.' : 'Its owner alone reads it.'}
				For everyone else it isn't there.
			</small>
		</span>
	</label>
</fieldset>

<style>
	fieldset {
		display: grid;
		gap: var(--space-3);
		border: 0;
		margin: 0;
		padding: 0;
	}
	legend {
		padding: 0;
		margin-bottom: var(--space-2);
		font-weight: 600;
	}
	.pick {
		align-items: start;
	}
	small {
		display: block;
		color: var(--soft);
		font-size: var(--small);
	}
</style>
