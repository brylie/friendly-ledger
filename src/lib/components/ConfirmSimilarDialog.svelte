<script lang="ts">
	// "Confirm similar payments" on Categorize payments (docs/screens/categorize.md).
	import { formatDate } from '#lib/domain/import-plan.ts';
	import { formatCents } from '#lib/domain/money.ts';
	import { plural, splitText, type CategorizeScreen } from '#lib/screens/categorize.svelte.ts';

	interface Props {
		screen: CategorizeScreen;
		/** The dialog element, for the page to open after `screen.openBulk()`. */
		dialog?: HTMLDialogElement | undefined;
	}

	let { screen, dialog = $bindable() }: Props = $props();

	function confirmBulk() {
		// The payments are chosen before the dialog closes: closing it can clear the list.
		const pending = screen.confirmBulk();
		dialog?.close();
		void pending;
	}
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="bulk-heading"
	onclose={() => {
		// In the Table view the list comes from the ticked rows, so nothing is left to offer.
		if (screen.view === 'table') screen.similar = [];
	}}
>
	<h2 id="bulk-heading">Confirm similar payments</h2>
	<p class="muted">Each payment gets the split shown. Untick any you want to look at one by one.</p>
	<table class="list">
		<thead>
			<tr>
				<th scope="col">Confirm</th>
				<th scope="col">Date</th>
				<th scope="col">Payer</th>
				<th scope="col" class="amount">Amount</th>
				<th scope="col">Split</th>
			</tr>
		</thead>
		<tbody>
			{#each screen.similar as payment (payment.id)}
				<tr>
					<td>
						<input
							type="checkbox"
							value={payment.id}
							bind:group={screen.picked}
							aria-label="Confirm the payment from {payment.payerName ?? 'no name'} on {formatDate(
								payment.dateLocal
							)}"
						/>
					</td>
					<td>{formatDate(payment.dateLocal)}</td>
					<td>{payment.payerName ?? payment.payerEmail ?? ''}</td>
					<td class="amount">{formatCents(payment.grossCents)}</td>
					<td>{splitText(payment)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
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
			disabled={screen.picked.length === 0}
			onclick={confirmBulk}
		>
			Confirm {plural(screen.picked.length, 'payment', 'payments')}
		</button>
	</div>
</dialog>

<style>
	dialog {
		max-width: 760px;
	}

	.end {
		justify-content: flex-end;
		margin-top: 16px;
	}

	input[type='checkbox'] {
		accent-color: var(--accent);
	}
</style>
