<!-- Import a PayPal file: preview, import, and undo (docs/screens/import.md). -->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import type { ImportSummary } from '#lib/db/import.ts';
	import { appSql } from '#lib/db/sql.ts';
	import { backUpNow } from '#lib/backups.ts';
	import { formatDate } from '#lib/domain/import-plan.ts';
	import ImportPreview from '#lib/components/ImportPreview.svelte';
	import { ImportScreen, plural, range, steps } from '#lib/screens/import.svelte.ts';

	const screen = new ImportScreen(appSql);
	let undoTarget = $state<ImportSummary | null>(null);
	let undoDialog = $state<HTMLDialogElement>();
	let fileInput = $state<HTMLInputElement>();

	function openPicker() {
		fileInput?.click();
	}

	onMount(() => {
		void screen.refreshHistory();
	});

	async function chooseFile(event: Event & { currentTarget: HTMLInputElement }) {
		const file = event.currentTarget.files?.[0];
		// Clearing the field lets the same file be chosen again.
		event.currentTarget.value = '';
		if (!file) return;
		await screen.chooseFile(file.name, () => file.text());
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
		await screen.undo(target);
	}
</script>

<h1>Import PayPal payments</h1>
<p class="muted">Nothing is saved until you choose "Import". You can undo a whole import later.</p>

<ol class="steps" aria-label="Steps">
	{#each steps as label, index (label)}
		<li aria-current={index + 1 === screen.stepNumber ? 'step' : undefined}>
			{index + 1}. {label}{index + 1 < screen.stepNumber ? ' ✓' : ''}
		</li>
	{/each}
</ol>

<div role="status">
	{#if screen.message}<p class="notice ok">{screen.message}</p>{/if}
</div>
<div role="alert">
	{#if screen.error}<p class="notice error">{screen.error}</p>{/if}
</div>

<input
	bind:this={fileInput}
	type="file"
	accept=".csv,text/csv"
	hidden
	onchange={chooseFile}
	aria-label="PayPal file"
/>

{#if screen.step.name === 'choose'}
	<section class="card" aria-labelledby="choose-heading">
		<h2 id="choose-heading">Choose file</h2>
		<p>The app reads the file and never moves, changes or deletes it.</p>
		<button type="button" class="button" disabled={screen.busy} onclick={openPicker}>
			Choose PayPal file
		</button>
		<p class="muted hint">
			Use the file as downloaded from PayPal. Opening and saving it in Excel can change it.
		</p>
	</section>
{:else if screen.step.name === 'not-a-statement'}
	<section class="card" aria-labelledby="columns-heading">
		<h2 id="columns-heading">Check columns</h2>
		<p class="notice error">This file doesn't look like a PayPal statement.</p>
		<p>Nothing was saved.</p>
		<button type="button" class="button" disabled={screen.busy} onclick={openPicker}>
			Choose a different file
		</button>
	</section>
{:else if screen.step.name === 'missing-columns'}
	<section class="card" aria-labelledby="columns-heading">
		<h2 id="columns-heading">Check columns</h2>
		<p class="notice error">
			{screen.step.columns.length === 1
				? 'This file has no column named:'
				: 'This file has no columns named:'}
			{screen.step.columns.join(', ')}.
		</p>
		<p>
			Nothing was saved. Use the file as downloaded from PayPal. Choosing which of the file's
			columns to use is not built yet.
		</p>
		<button type="button" class="button" disabled={screen.busy} onclick={openPicker}>
			Choose a different file
		</button>
	</section>
{:else if screen.step.name === 'preview'}
	{@const fileName = screen.step.fileName}
	{@const plan = screen.step.plan}
	<ImportPreview
		{fileName}
		{plan}
		shown={screen.shown}
		busy={screen.busy}
		toggle={screen.toggle}
		{openPicker}
		runImport={() => screen.runImport(fileName, plan, backUpNow)}
	/>
{:else}
	{@const done = screen.step}
	<section class="card" aria-labelledby="done-heading">
		<h2 id="done-heading">{plural(done.count, 'payment', 'payments')} imported.</h2>
		<p>
			{done.count - done.needsDecision} have a suggestion. {done.needsDecision} need your decision.
		</p>
		<div class="actions">
			<a class="button" href={resolve('/categorize')}>Categorize payments</a>
			<button type="button" class="button secondary" disabled={screen.busy} onclick={openPicker}>
				Import another file
			</button>
			<button
				type="button"
				class="button quiet"
				disabled={screen.busy}
				onclick={() => {
					void askUndo(screen.doneEntry);
				}}
			>
				Undo this import
			</button>
		</div>
	</section>
{/if}

<section aria-labelledby="history-heading">
	<h2 id="history-heading">Earlier imports</h2>
	{#if !screen.historyLoaded}
		<p class="muted">Loading…</p>
	{:else if screen.historyFailed}
		<p class="notice error">
			The list of imports could not be read. Open Import again to try again.
		</p>
	{:else if screen.history.length === 0}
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
				{#each screen.history as entry (entry.id)}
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
									disabled={screen.busy}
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
