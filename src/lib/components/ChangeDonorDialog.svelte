<script lang="ts">
	// "Change the donor" on Categorize payments (docs/screens/categorize.md).
	import { formatAmount, formatDate } from '#lib/domain/import-plan.ts';
	import type { CategorizeScreen } from '#lib/screens/categorize.svelte.ts';
	import type { PaymentView } from '#lib/db/categorize-read.ts';

	interface Props {
		screen: CategorizeScreen;
		/** The dialog element, for the page to open after `screen.openDonor()`. */
		dialog?: HTMLDialogElement | undefined;
	}

	let { screen, dialog = $bindable() }: Props = $props();

	function saveDonor(payment: PaymentView) {
		const pending = screen.saveDonor(payment);
		dialog?.close();
		void pending;
	}
</script>

<dialog bind:this={dialog} aria-labelledby="donor-heading">
	<h2 id="donor-heading">Change the donor</h2>
	{#if screen.donorTarget}
		{@const target = screen.donorTarget}
		<p>
			Payment of {formatAmount(target.grossCents, target.currency)} on {formatDate(
				target.dateLocal
			)} from
			{target.payerName ?? target.payerEmail ?? 'no name'}.
		</p>
		<label>
			Donor
			<select bind:value={screen.donorPick}>
				{#each screen.donors as donor (donor.id)}
					<option value={String(donor.id)}>
						{donor.displayName}{donor.email ? ` (${donor.email})` : ''}
					</option>
				{/each}
				<option value="new">
					A new donor named {target.payerName ?? target.payerEmail ?? 'No name'}
				</option>
			</select>
		</label>
		<p class="muted">
			Only this payment moves, with any refund of it. The payer's email stays with the donor it has
			now, so later payments from that email still go to that donor. If the payment is not confirmed
			yet, the app suggests its accounts again.
		</p>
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
				disabled={screen.donorPick === ''}
				onclick={() => {
					saveDonor(target);
				}}
			>
				Change donor
			</button>
		</div>
	{/if}
</dialog>

<style>
	dialog label {
		display: flex;
		gap: 8px;
		align-items: center;
		font-weight: 500;
	}

	dialog {
		max-width: 760px;
	}

	.end {
		justify-content: flex-end;
		margin-top: 16px;
	}
</style>
