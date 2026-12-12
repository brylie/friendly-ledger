<script lang="ts">
	// The Table view of Categorize payments (docs/screens/categorize.md).
	import { formatAmount, formatDate } from '#lib/domain/import-plan.ts';
	import { sourceLabel, statusLabel } from '#lib/domain/suggestions.ts';
	import { splitText, type CategorizeScreen } from '#lib/screens/categorize.svelte.ts';

	interface Props {
		screen: CategorizeScreen;
		/** "Review the ticked": opens the "Confirm similar payments" dialog. */
		onreview: () => void;
	}

	let { screen, onreview }: Props = $props();
</script>

<section class="card" aria-labelledby="table-heading">
	<h2 id="table-heading" tabindex="-1">{screen.monthLabel}</h2>
	<p class="muted">
		Choose a payer to open the payment. Tick suggested payments that share a reason to confirm them
		together.
	</p>
	<table class="list">
		<thead>
			<tr>
				<th scope="col">Tick</th>
				<th scope="col">Date</th>
				<th scope="col">Payer</th>
				<th scope="col" class="amount">Amount</th>
				<th scope="col">Split</th>
				<th scope="col">Source</th>
				<th scope="col">Status</th>
			</tr>
		</thead>
		<tbody>
			{#each screen.queue as payment (payment.id)}
				{@const blocked = screen.untickable(payment)}
				{@const who = payment.payerName ?? payment.payerEmail ?? 'No name'}
				<tr>
					<td>
						<input
							type="checkbox"
							value={payment.id}
							bind:group={screen.ticked}
							disabled={screen.busy || blocked !== null}
							aria-label="Tick the payment from {who} on {formatDate(payment.dateLocal)}{blocked ===
							null
								? ''
								: `. Not available: ${blocked}`}"
						/>
					</td>
					<td>{formatDate(payment.dateLocal)}</td>
					<td>
						<button
							type="button"
							class="link"
							onclick={() => {
								screen.openRow(payment);
							}}
						>
							{who}
						</button>
					</td>
					<td class="amount">{formatAmount(payment.grossCents, payment.currency)}</td>
					<td>{splitText(payment)}</td>
					<td>{sourceLabel(payment.lines.map((line) => line.source))}</td>
					<td>{statusLabel(payment.status)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
	<div class="actions">
		<button
			type="button"
			class="button"
			disabled={screen.busy || screen.ticked.length === 0}
			onclick={onreview}
		>
			Review the {screen.ticked.length} ticked
		</button>
	</div>
</section>

<style>
	input[type='checkbox'] {
		accent-color: var(--accent);
	}
</style>
