<script lang="ts">
	// "Merge two donors" on the Donors screen (docs/screens/donors.md).
	import { formatDate } from '#lib/domain/import-plan.ts';
	import { formatCents } from '#lib/domain/money.ts';
	import type { DonorView } from '#lib/db/donors.ts';
	import { addressLine, addressLines, type DonorsScreen } from '#lib/screens/donors.svelte.ts';

	interface Props {
		screen: DonorsScreen;
		/** The dialog element, for the page to open after `screen.compare()`. */
		dialog?: HTMLDialogElement | undefined;
	}

	let { screen, dialog = $bindable() }: Props = $props();

	function paymentCount(donor: DonorView): number {
		return donor.years.reduce((sum, year) => sum + year.payments.length, 0);
	}

	function yearTotal(donor: DonorView): number {
		return donor.years.find((year) => year.year === screen.year)?.totalCents ?? 0;
	}

	async function merge() {
		if (await screen.merge()) dialog?.close();
	}
</script>

<dialog bind:this={dialog} aria-labelledby="merge-heading">
	<h2 id="merge-heading">Merge two donors</h2>
	{#if screen.pair}
		<div class="columns">
			{#each screen.pair as donor (donor.id)}
				<section aria-label={donor.fields.name}>
					<h3>{donor.fields.name}</h3>
					<p class="muted">
						{donor.fields.greeting === '' ? 'No greeting' : `Greeting: ${donor.fields.greeting}`}
					</p>
					<h4>Emails</h4>
					{#if donor.emails.length === 0}
						<p class="muted">No email</p>
					{:else}
						<ul>
							{#each donor.emails as email (email)}<li>{email}</li>{/each}
						</ul>
					{/if}
					<h4>Address</h4>
					{#if addressLines(donor).length === 0}
						<p class="muted">No address</p>
					{:else}
						<p>
							{#each addressLines(donor) as line, index (index)}{line}<br />{/each}
						</p>
					{/if}
					<p>
						{paymentCount(donor) === 1 ? '1 payment' : `${paymentCount(donor)} payments`}<br />
						{screen.year} contributions: {formatCents(yearTotal(donor))}
					</p>
					{#each donor.letters.filter((letter) => letter.status === 'sent') as letter (letter.taxYear)}
						<p>
							Letter for {letter.taxYear} sent on {formatDate((letter.sentAt ?? '').slice(0, 10))}
						</p>
					{/each}
				</section>
			{/each}
		</div>

		{#if screen.blocked}
			<p class="notice warn" role="alert">{screen.blocked}</p>
		{:else}
			<fieldset>
				<legend>Name and greeting</legend>
				{#each screen.pair as donor (donor.id)}
					<label>
						<input type="radio" name="keep-name" value={donor.id} bind:group={screen.keepName} />
						<span>
							{donor.fields.name}{donor.fields.greeting === ''
								? ''
								: ` (greeting: ${donor.fields.greeting})`}
							{#if donor.emails[0]}<span class="muted">· {donor.emails[0]}</span>{/if}
						</span>
					</label>
				{/each}
			</fieldset>
			<fieldset>
				<legend>Address</legend>
				{#each screen.pair as donor (donor.id)}
					<label>
						<input
							type="radio"
							name="keep-address"
							value={donor.id}
							bind:group={screen.keepAddress}
						/>
						{addressLine(donor)}
					</label>
				{/each}
			</fieldset>
			<p class="muted">
				All emails and payments go to the donor whose name you keep. The other donor is no longer
				listed. You can undo this right after.
			</p>
		{/if}

		<div role="alert">
			{#if screen.mergeError}<p class="notice error">{screen.mergeError}</p>{/if}
		</div>

		<div class="actions end">
			<button
				type="button"
				class="button secondary"
				onclick={() => {
					dialog?.close();
				}}
			>
				Cancel
			</button>
			<button
				type="button"
				class="button"
				disabled={screen.busy || screen.blocked !== null}
				onclick={() => void merge()}
			>
				Merge donors
			</button>
		</div>
	{/if}
</dialog>

<style>
	dialog {
		max-width: 760px;
	}
	.columns {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 24px;
	}
	h3 {
		margin: 0 0 4px;
	}
	h4 {
		margin: 12px 0 4px;
		font-size: 14px;
	}
	ul {
		padding: 0;
		margin: 0;
		list-style: none;
	}
	p {
		margin: 4px 0;
	}
	fieldset {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 0;
		margin: 16px 0 0;
		border: none;
	}
	legend {
		margin-bottom: 6px;
		font-weight: 600;
	}
	label {
		display: flex;
		gap: 8px;
		align-items: center;
	}
</style>
