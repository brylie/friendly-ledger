<script lang="ts">
	// The Preview step of Import a PayPal file (docs/screens/import.md): what an import of the
	// chosen file would do. Nothing is saved here.
	import {
		closedMonthNotice,
		formatAmount,
		formatDate,
		type ImportPlan
	} from '#lib/domain/import-plan.ts';
	import { OTHER_CURRENCY_REASON } from '#lib/domain/suggestions.ts';
	import {
		alsoInFileLine,
		noId,
		otherCurrency,
		plural,
		range,
		taxYears,
		total,
		type Shown
	} from '#lib/screens/import.svelte.ts';

	interface Props {
		fileName: string;
		plan: ImportPlan;
		/** Which of the three counts has its rows listed. */
		shown: Shown | null;
		busy: boolean;
		toggle: (list: Shown) => void;
		openPicker: () => void;
		runImport: () => void;
	}

	let { fileName, plan, shown, busy, toggle, openPicker, runImport }: Props = $props();

	const newCount = $derived(plan.payments.length);
	const alsoInFile = $derived(
		alsoInFileLine(
			plan.newDonors.length,
			plan.summary.possibleMatches,
			plan.summary.newSubscriptions
		)
	);
</script>

<section class="card" aria-labelledby="preview-heading">
	<h2 id="preview-heading">Preview of {fileName}</h2>
	<p class="muted">
		{range(plan.dateRange?.from ?? null, plan.dateRange?.to ?? null)}
		· {plural(plan.rowCount, 'row', 'rows')}
	</p>

	<dl class="counts">
		<div>
			<dt>New payments</dt>
			<dd class="big">{newCount}</dd>
			<dd class="muted">
				{newCount === 0
					? 'Nothing new in this file.'
					: `Will be added to the ${taxYears(plan)} records.`}
			</dd>
			{#if newCount > 0}
				<dd>
					<button
						type="button"
						class="link"
						aria-expanded={shown === 'new'}
						aria-controls="preview-rows"
						onclick={() => {
							toggle('new');
						}}
					>
						{shown === 'new' ? 'Hide them' : 'Show them'}<span class="visually-hidden">
							: new payments
						</span>
					</button>
				</dd>
			{/if}
		</div>
		<div>
			<dt>Already imported, skipped</dt>
			<dd class="big">{plan.duplicates.length}</dd>
			<dd class="muted">Same PayPal Transaction ID as an earlier import.</dd>
			{#if plan.duplicates.length > 0}
				<dd>
					<button
						type="button"
						class="link"
						aria-expanded={shown === 'duplicates'}
						aria-controls="preview-rows"
						onclick={() => {
							toggle('duplicates');
						}}
					>
						{shown === 'duplicates' ? 'Hide them' : 'Show them'}<span class="visually-hidden">
							: payments already imported
						</span>
					</button>
				</dd>
			{/if}
		</div>
		<div>
			<dt>Not money in, skipped</dt>
			<dd class="big">{total(plan.notMoneyIn)}</dd>
			<dd class="muted">
				Transfers to the bank and PayPal holds.
				{plan.notMoneyIn.map((entry) => `${entry.description} (${entry.count})`).join(', ')}
			</dd>
			{#if plan.notMoneyInRows.length > 0}
				<dd>
					<button
						type="button"
						class="link"
						aria-expanded={shown === 'not-money-in'}
						aria-controls="preview-rows"
						onclick={() => {
							toggle('not-money-in');
						}}
					>
						{shown === 'not-money-in' ? 'Hide them' : 'Show them'}<span class="visually-hidden">
							: rows that are not money in
						</span>
					</button>
				</dd>
			{/if}
		</div>
	</dl>

	<div id="preview-rows" class="rows">
		{#if shown === 'new'}
			<table class="list">
				<caption>New payments</caption>
				<thead>
					<tr>
						<th scope="col">Date</th>
						<th scope="col">Payer</th>
						<th scope="col">PayPal description</th>
						<th scope="col" class="amount">Amount</th>
					</tr>
				</thead>
				<tbody>
					{#each plan.payments as { payment } (payment.rowNumber)}
						<tr>
							<td>{formatDate(payment.dateLocal)}</td>
							<td>{payment.payerName ?? payment.payerEmail ?? 'No name'}</td>
							<td>{payment.description}</td>
							<td class="amount">{formatAmount(payment.grossCents, payment.currency)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else if shown === 'duplicates'}
			<table class="list">
				<caption>Already imported, skipped</caption>
				<thead>
					<tr>
						<th scope="col">Date</th>
						<th scope="col">Payer</th>
						<th scope="col">PayPal Transaction ID</th>
						<th scope="col" class="amount">Amount</th>
					</tr>
				</thead>
				<tbody>
					{#each plan.duplicates as payment (payment.rowNumber)}
						<tr>
							<td>{formatDate(payment.dateLocal)}</td>
							<td>{payment.payerName ?? payment.payerEmail ?? 'No name'}</td>
							<td>{payment.transactionId ?? 'None'}</td>
							<td class="amount">{formatAmount(payment.grossCents, payment.currency)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else if shown === 'not-money-in'}
			<table class="list">
				<caption>Not money in, skipped</caption>
				<thead>
					<tr>
						<th scope="col">Row in the file</th>
						<th scope="col">PayPal description</th>
						<th scope="col" class="amount">Amount</th>
					</tr>
				</thead>
				<tbody>
					{#each plan.notMoneyInRows as row (row.rowNumber)}
						<tr>
							<td>{row.rowNumber}</td>
							<td>{row.description}</td>
							<td class="amount">{formatAmount(row.grossCents, row.currency)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>

	{#each plan.closedMonths as entry (entry.month)}
		<p class="notice warn">{closedMonthNotice(entry)}</p>
	{/each}
	{#each plan.unknownTypes as entry (entry.description)}
		<p class="notice warn">
			New PayPal type: "{entry.description}" ({plural(entry.count, 'payment', 'payments')}).
			{entry.count === 1 ? 'It goes' : 'They go'} to Needs your decision.
		</p>
	{/each}
	{#if otherCurrency(plan) > 0}
		<p class="notice warn">
			{otherCurrency(plan) === 1
				? '1 payment is not in US dollars. It goes to Needs your decision.'
				: `${otherCurrency(plan)} payments are not in US dollars. They go to Needs your decision.`}
			{OTHER_CURRENCY_REASON}
		</p>
	{/if}
	{#if noId(plan) > 0}
		<p class="notice warn">
			{noId(plan) === 1
				? '1 payment has no PayPal transaction ID. It goes to Needs your decision.'
				: `${noId(plan)} payments have no PayPal transaction ID. They go to Needs your decision.`}
		</p>
	{/if}
	{#each plan.unreadable as row (row.rowNumber)}
		<p class="notice warn">Row {row.rowNumber} was not imported: {row.reason}</p>
	{/each}

	{#if newCount > 0}
		<h3>What the app suggests for the {plural(newCount, 'new payment', 'new payments')}</h3>
		<p class="muted">You confirm each one in Categorize payments.</p>
		<table class="list">
			<tbody>
				<tr>
					<th scope="row">Contribution only</th>
					<td class="amount">{plan.summary.contributionOnly}</td>
				</tr>
				<tr>
					<th scope="row">Subscription only</th>
					<td class="amount">{plan.summary.subscriptionOnly}</td>
				</tr>
				<tr>
					<th scope="row">Subscription and contribution</th>
					<td class="amount">{plan.summary.subscriptionAndContribution}</td>
				</tr>
				<tr>
					<th scope="row">Refunds</th>
					<td class="amount">{plan.summary.refunds}</td>
				</tr>
				<tr>
					<th scope="row">
						Needs your decision
						{#if plan.summary.needsDecision.length > 0}
							<ul class="reasons">
								{#each plan.summary.needsDecision as reason (reason.code)}
									<li>{reason.label}: {reason.count}</li>
								{/each}
							</ul>
						{/if}
					</th>
					<td class="amount">{total(plan.summary.needsDecision)}</td>
				</tr>
			</tbody>
		</table>
		{#if alsoInFile}
			<p class="muted">{alsoInFile}</p>
		{/if}
	{/if}

	<div class="actions end">
		<button type="button" class="button secondary" disabled={busy} onclick={openPicker}>
			Choose a different file
		</button>
		<button type="button" class="button" disabled={busy || newCount === 0} onclick={runImport}>
			{newCount === 0 ? 'Nothing to import' : `Import ${plural(newCount, 'payment', 'payments')}`}
		</button>
	</div>
</section>

<style>
	.counts {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 16px;
		margin: 16px 0;
	}

	.counts div {
		padding: 12px 14px;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: var(--radius);
	}

	dt {
		font-weight: 600;
	}

	dd {
		margin: 0;
	}

	.rows caption {
		text-align: start;
		font-weight: 600;
		padding: 12px 0 4px;
	}

	.big {
		font-size: 28px;
		font-weight: 600;
	}

	h3 {
		margin: 20px 0 0;
		font-size: 15px;
	}

	table.list th[scope='row'] {
		font-weight: 500;
		color: var(--text);
		background: none;
	}

	.reasons {
		margin: 4px 0 0;
		padding-left: 18px;
		font-weight: 400;
		color: var(--text-muted);
	}

	.end {
		justify-content: flex-end;
		margin-top: 20px;
	}
</style>
