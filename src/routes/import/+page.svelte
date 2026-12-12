<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		listImports,
		prepareImport,
		saveImport,
		undoImport,
		type ImportSummary
	} from '#lib/db/import.ts';
	import { appSql } from '#lib/db/sql.ts';
	import { refreshTodo } from '#lib/todo.svelte.ts';
	import { backUpNow } from '#lib/backups.ts';
	import {
		closedMonthNotice,
		formatAmount,
		formatDate,
		type ImportPlan
	} from '#lib/domain/import-plan.ts';
	import { OTHER_CURRENCY_REASON } from '#lib/domain/suggestions.ts';

	// docs/screens/import.md. Nothing is saved until "Import".
	type Step =
		| { name: 'choose' }
		| { name: 'not-a-statement' }
		| { name: 'missing-columns'; columns: string[] }
		| { name: 'preview'; fileName: string; plan: ImportPlan }
		| { name: 'done'; batchId: number; count: number; needsDecision: number };

	let step = $state<Step>({ name: 'choose' });
	let history = $state<ImportSummary[]>([]);
	let historyLoaded = $state(false);
	let busy = $state(false);
	let error = $state('');
	let message = $state('');
	/** Which of the three preview counts has its rows listed. */
	let shown = $state<'new' | 'duplicates' | 'not-money-in' | null>(null);
	let undoTarget = $state<ImportSummary | null>(null);
	let undoDialog = $state<HTMLDialogElement>();
	let fileInput = $state<HTMLInputElement>();

	const steps = ['Choose file', 'Check columns', 'Preview', 'Import'];
	const stepNumber = $derived(
		{ choose: 1, 'not-a-statement': 2, 'missing-columns': 2, preview: 3, done: 4 }[step.name]
	);

	function openPicker() {
		fileInput?.click();
	}

	function plural(count: number, one: string, many: string): string {
		return count === 1 ? `1 ${one}` : `${count} ${many}`;
	}

	function alsoInFileLine(donors: number, possibleMatches: number, subscriptions: number): string {
		const parts: string[] = [];
		if (donors > 0) {
			const match =
				possibleMatches > 0
					? ` (${plural(possibleMatches, 'possible match', 'possible matches')})`
					: '';
			parts.push(`${plural(donors, 'new donor', 'new donors')}${match}`);
		}
		if (subscriptions > 0) {
			parts.push(plural(subscriptions, 'new PayPal subscription', 'new PayPal subscriptions'));
		}
		if (parts.length === 0) return '';
		const lookUp = subscriptions > 0 ? ' You look each subscription up in PayPal once.' : '';
		return `Also in this file: ${parts.join(', and ')}.${lookUp}`;
	}

	function total(entries: readonly { count: number }[]): number {
		return entries.reduce((sum, entry) => sum + entry.count, 0);
	}

	async function refreshHistory() {
		try {
			history = await listImports(appSql);
			historyLoaded = true;
		} catch {
			error = 'The list of imports could not be read.';
		}
	}

	onMount(() => {
		void refreshHistory();
	});

	async function chooseFile(event: Event & { currentTarget: HTMLInputElement }) {
		const file = event.currentTarget.files?.[0];
		// Clearing the field lets the same file be chosen again.
		event.currentTarget.value = '';
		if (!file) return;
		busy = true;
		error = '';
		message = '';
		try {
			const prepared = await prepareImport(appSql, await file.text());
			shown = null;
			if (prepared.ok) step = { name: 'preview', fileName: file.name, plan: prepared.plan };
			else if (prepared.looksLikeStatement) {
				step = { name: 'missing-columns', columns: prepared.missingColumns };
			} else step = { name: 'not-a-statement' };
		} catch {
			error = 'The file could not be read. Nothing was saved.';
		} finally {
			busy = false;
		}
	}

	async function runImport(fileName: string, plan: ImportPlan) {
		busy = true;
		error = '';
		try {
			// A copy of the records before the import (D74). A failed copy does not stop the
			// import: Home shows it.
			await backUpNow().catch(() => null);
			const batchId = await saveImport(appSql, fileName, plan);
			step = {
				name: 'done',
				batchId,
				count: plan.payments.length,
				needsDecision: total(plan.summary.needsDecision)
			};
			await Promise.all([refreshHistory(), refreshTodo()]);
		} catch {
			error =
				'The import did not finish. Nothing was saved. Try again, and if it happens again, restart the app.';
		} finally {
			busy = false;
		}
	}

	async function askUndo(entry: ImportSummary | undefined) {
		if (!entry) return;
		undoTarget = entry;
		// The question is drawn first, so the dialog opens with the focus on Cancel.
		await tick();
		undoDialog?.showModal();
	}

	async function confirmUndo() {
		const target = undoTarget;
		undoDialog?.close();
		if (!target) return;
		busy = true;
		error = '';
		try {
			await undoImport(appSql, target.id);
			message = `The import of ${target.fileName} was undone.`;
			step = { name: 'choose' };
			await Promise.all([refreshHistory(), refreshTodo()]);
		} catch {
			error = 'The import could not be undone. Nothing was changed.';
		} finally {
			busy = false;
		}
	}

	function toggle(list: 'new' | 'duplicates' | 'not-money-in') {
		shown = shown === list ? null : list;
	}

	function range(from: string | null, to: string | null): string {
		return from && to ? `${formatDate(from)} to ${formatDate(to)}` : '';
	}

	function otherCurrency(plan: ImportPlan): number {
		return plan.payments.filter(
			// A refund has its own reason, so it is not counted.
			(planned) => planned.payment.grossCents > 0 && planned.payment.currency !== 'USD'
		).length;
	}

	function noId(plan: ImportPlan): number {
		return plan.payments.filter(({ payment }) => payment.transactionId === null).length;
	}

	function taxYears(plan: ImportPlan): string {
		const years = [...new Set(plan.payments.map(({ payment }) => payment.taxYear))];
		years.sort((a, b) => a - b);
		return years.join(' and ');
	}
</script>

<h1>Import PayPal payments</h1>
<p class="muted">Nothing is saved until you choose "Import". You can undo a whole import later.</p>

<ol class="steps" aria-label="Steps">
	{#each steps as label, index (label)}
		<li aria-current={index + 1 === stepNumber ? 'step' : undefined}>
			{index + 1}. {label}{index + 1 < stepNumber ? ' ✓' : ''}
		</li>
	{/each}
</ol>

<div role="status">
	{#if message}<p class="notice ok">{message}</p>{/if}
</div>
<div role="alert">
	{#if error}<p class="notice error">{error}</p>{/if}
</div>

<input
	bind:this={fileInput}
	type="file"
	accept=".csv,text/csv"
	hidden
	onchange={chooseFile}
	aria-label="PayPal file"
/>

{#if step.name === 'choose'}
	<section class="card" aria-labelledby="choose-heading">
		<h2 id="choose-heading">Choose file</h2>
		<p>The app reads the file and never moves, changes or deletes it.</p>
		<button type="button" class="button" disabled={busy} onclick={openPicker}>
			Choose PayPal file
		</button>
		<p class="muted hint">
			Use the file as downloaded from PayPal. Opening and saving it in Excel can change it.
		</p>
	</section>
{:else if step.name === 'not-a-statement'}
	<section class="card" aria-labelledby="columns-heading">
		<h2 id="columns-heading">Check columns</h2>
		<p class="notice error">This file doesn't look like a PayPal statement.</p>
		<p>Nothing was saved.</p>
		<button type="button" class="button" disabled={busy} onclick={openPicker}>
			Choose a different file
		</button>
	</section>
{:else if step.name === 'missing-columns'}
	<section class="card" aria-labelledby="columns-heading">
		<h2 id="columns-heading">Check columns</h2>
		<p class="notice error">
			{step.columns.length === 1
				? 'This file has no column named:'
				: 'This file has no columns named:'}
			{step.columns.join(', ')}.
		</p>
		<p>
			Nothing was saved. Use the file as downloaded from PayPal. Choosing which of the file's
			columns to use is not built yet.
		</p>
		<button type="button" class="button" disabled={busy} onclick={openPicker}>
			Choose a different file
		</button>
	</section>
{:else if step.name === 'preview'}
	{@const plan = step.plan}
	{@const fileName = step.fileName}
	{@const newCount = plan.payments.length}
	{@const alsoInFile = alsoInFileLine(
		plan.newDonors.length,
		plan.summary.possibleMatches,
		plan.summary.newSubscriptions
	)}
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
			<button
				type="button"
				class="button"
				disabled={busy || newCount === 0}
				onclick={() => runImport(fileName, plan)}
			>
				{newCount === 0 ? 'Nothing to import' : `Import ${plural(newCount, 'payment', 'payments')}`}
			</button>
		</div>
	</section>
{:else}
	{@const batchId = step.batchId}
	<section class="card" aria-labelledby="done-heading">
		<h2 id="done-heading">{plural(step.count, 'payment', 'payments')} imported.</h2>
		<p>
			{step.count - step.needsDecision} have a suggestion. {step.needsDecision} need your decision.
		</p>
		<div class="actions">
			<a class="button" href={resolve('/categorize')}>Categorize payments</a>
			<button type="button" class="button secondary" disabled={busy} onclick={openPicker}>
				Import another file
			</button>
			<button
				type="button"
				class="button quiet"
				disabled={busy}
				onclick={() => {
					void askUndo(history.find((entry) => entry.id === batchId));
				}}
			>
				Undo this import
			</button>
		</div>
	</section>
{/if}

<section aria-labelledby="history-heading">
	<h2 id="history-heading">Earlier imports</h2>
	{#if !historyLoaded}
		<p class="muted">Loading…</p>
	{:else if history.length === 0}
		<p class="muted">
			No imports yet. Download the month's statement from PayPal, then choose the file here.
		</p>
	{:else}
		<table class="list">
			<thead>
				<tr>
					<th scope="col">File</th>
					<th scope="col">Imported</th>
					<th scope="col">Dates in the file</th>
					<th scope="col" class="amount">New payments</th>
					<th scope="col" class="amount">Duplicates skipped</th>
					<th scope="col" class="undo">Undo</th>
				</tr>
			</thead>
			<tbody>
				{#each history as entry (entry.id)}
					<tr>
						<td>{entry.fileName}</td>
						<td>{formatDate(entry.importedAt.slice(0, 10))}</td>
						<td>{range(entry.dateFrom, entry.dateTo)}</td>
						<td class="amount">{entry.newPayments}</td>
						<td class="amount">{entry.duplicates}</td>
						<td class="undo">
							{#if entry.undoBlocked}
								<span class="muted">{entry.undoBlocked}</span>
							{:else}
								<button
									type="button"
									class="button secondary"
									disabled={busy}
									aria-label="Undo the import of {entry.fileName}"
									onclick={() => {
										void askUndo(entry);
									}}
								>
									Undo import
								</button>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</section>

<dialog bind:this={undoDialog} aria-labelledby="undo-heading" onclose={() => (undoTarget = null)}>
	{#if undoTarget}
		<h2 id="undo-heading">Undo this import?</h2>
		<p>
			Its {plural(undoTarget.paymentCount, 'payment', 'payments')} will be removed, with the donors and
			subscription links it created.
		</p>
		{#if undoTarget.confirmedCount > 0}
			<p class="notice warn">
				{undoTarget.confirmedCount === 1
					? '1 payment is confirmed. Its categorization will be lost.'
					: `${undoTarget.confirmedCount} payments are confirmed. Their categorization will be lost.`}
			</p>
		{/if}
		<div class="actions end">
			<!-- The question opens on Cancel, never on the button that removes the payments (#57). -->
			<!-- svelte-ignore a11y_autofocus -->
			<button type="button" class="button secondary" autofocus onclick={() => undoDialog?.close()}>
				Cancel
			</button>
			<button type="button" class="button" onclick={confirmUndo}>Undo the import</button>
		</div>
	{/if}
</dialog>

<style>
	.steps {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 20px;
		margin: 16px 0;
		padding: 0;
		list-style: none;
		color: var(--text-muted);
	}

	.steps li[aria-current='step'] {
		color: var(--text);
		font-weight: 600;
	}

	.hint {
		margin: 12px 0 0;
	}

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

	/* Undo is set apart from the row's data (#57). */
	.undo {
		text-align: end;
		padding-left: 24px;
		white-space: nowrap;
	}

	section[aria-labelledby='history-heading'] {
		margin-top: 28px;
	}
</style>
