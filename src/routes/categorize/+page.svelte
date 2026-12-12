<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import CategorizeTable from '#lib/components/CategorizeTable.svelte';
	import ChangeDonorDialog from '#lib/components/ChangeDonorDialog.svelte';
	import ConfirmSimilarDialog from '#lib/components/ConfirmSimilarDialog.svelte';
	import PaymentEditor from '#lib/components/PaymentEditor.svelte';
	import type { PaymentLine, PaymentView } from '#lib/db/categorize-read.ts';
	import { appSql } from '#lib/db/sql.ts';
	import { monthName } from '#lib/domain/import-plan.ts';
	import { canGoBack, canGoForward } from '#lib/domain/history.ts';
	import { CategorizeScreen, filters, key, plural } from '#lib/screens/categorize.svelte.ts';

	// docs/screens/categorize.md. The screen's state and actions are in #lib/screens/ (D83).
	const screen = new CategorizeScreen(appSql, async () => {
		await tick();
		document.querySelector<HTMLElement>('#payment-heading, #table-heading')?.focus();
	});

	let bulkDialog = $state<HTMLDialogElement>();
	let donorDialog = $state<HTMLDialogElement>();
	let filterOpen = $state(false);
	const current = $derived(screen.current);

	const stepRoutes = { import: '/import', categorize: '/categorize', close: '/close' } as const;

	$effect(() => {
		screen.remember();
	});

	// "?payment=12" opens that payment, as Home's "Open payment" does.
	onMount(() => screen.load(Number(page.url.searchParams.get('payment'))));

	// A click or a focus outside the "Filter" panel closes it, and so does Escape.
	function closeFilter(event: Event) {
		const inside = event.target instanceof Element && event.target.closest('.filter') !== null;
		if (!inside) filterOpen = false;
	}

	function closeFilterOnEscape(event: KeyboardEvent) {
		if (event.key === 'Escape') filterOpen = false;
	}

	function openBulk() {
		screen.openBulk();
		bulkDialog?.showModal();
	}

	async function openDonor(payment: PaymentView) {
		if (await screen.openDonor(payment)) donorDialog?.showModal();
	}

	/** "‹ Back" or "Forward ›": the payment seen before or after, whatever its status now. */
	async function goHistory(by: -1 | 1) {
		screen.goHistory(by);
		await tick();
		document.querySelector<HTMLElement>('#payment-heading')?.focus();
	}
</script>

<svelte:window
	onpointerdown={closeFilter}
	onfocusin={closeFilter}
	onkeydown={closeFilterOnEscape}
/>

{#if !screen.loaded}
	<h1>Categorize payments</h1>
	<p class="muted">Loading…</p>
{:else if screen.months.length === 0}
	<h1>Categorize payments</h1>
	<div role="alert">
		{#if screen.error}<p class="notice error">{screen.error}</p>{/if}
	</div>
	<p>No payments yet. Import a PayPal file to start.</p>
	<a class="button" href={resolve('/import')}>Import</a>
{:else}
	<div class={['column', { wide: screen.view === 'table' }]}>
		<div class="top">
			<button
				type="button"
				class="button secondary arrow"
				aria-label={screen.previousMonth
					? `Previous month, ${screen.previousMonth.full}`
					: 'Previous month'}
				disabled={screen.busy || screen.previousMonth === null}
				onclick={() => {
					void screen.goMonth(-1);
				}}
			>
				<span aria-hidden="true">‹</span>{#if screen.previousMonth}<span>
						{screen.previousMonth.short}
					</span>{/if}
			</button>
			<h1>{screen.monthLabel} <span class="count">· {screen.countText}</span></h1>
			<button
				type="button"
				class="button secondary arrow"
				aria-label={screen.nextMonth ? `Next month, ${screen.nextMonth.full}` : 'Next month'}
				disabled={screen.busy || screen.nextMonth === null}
				onclick={() => {
					void screen.goMonth(1);
				}}
			>
				{#if screen.nextMonth}<span>{screen.nextMonth.short}</span>{/if}<span aria-hidden="true">
					›
				</span>
			</button>
			<div class="filter">
				<button
					type="button"
					class="button quiet"
					aria-expanded={filterOpen}
					aria-controls="filter-panel"
					onclick={() => {
						filterOpen = !filterOpen;
					}}
				>
					{screen.filter === 'todo' ? 'Filter' : `Filter: ${screen.filterLabel}`}
				</button>
				{#if filterOpen}
					<div id="filter-panel" class="panel">
						<label>
							View
							<select bind:value={screen.view} disabled={screen.busy}>
								<option value="one">One at a time</option>
								<option value="table">Table</option>
							</select>
						</label>
						<label>
							Show
							<select
								bind:value={screen.filter}
								onchange={() => void screen.changeView()}
								disabled={screen.busy}
							>
								{#each filters as option (option.value)}
									<option value={option.value}>{option.label}</option>
								{/each}
							</select>
						</label>
					</div>
				{/if}
			</div>
		</div>
		<div class="progress" aria-hidden="true"><div style:width="{screen.progress}%"></div></div>

		<div role="alert">
			{#if screen.error}<p class="notice error">{screen.error}</p>{/if}
		</div>
		<div role="status">
			{#if screen.saved}
				<p class="notice ok saved">
					<span>
						<strong>{screen.saved.text}</strong>
						{#if screen.similar.length > 0}
							{plural(screen.similar.length, 'more payment', 'more payments')} in {monthName(
								screen.monthKey
							)}
							{screen.similar.length === 1 ? 'looks' : 'look'} the same.
						{/if}
					</span>
					{#if screen.similar.length > 0}
						<button type="button" class="link" disabled={screen.busy} onclick={openBulk}>
							Review and confirm {screen.similar.length === 1
								? 'it'
								: `all ${screen.similar.length}`}
						</button>
					{/if}
					<button
						type="button"
						class="link"
						disabled={screen.busy}
						onclick={() => void screen.undoSaved()}
					>
						Undo
					</button>
				</p>
			{/if}
		</div>

		{#if screen.view === 'one'}
			<nav class="history" aria-label="Payments seen">
				<button
					type="button"
					class="button quiet"
					disabled={screen.busy || !canGoBack(screen.history)}
					onclick={() => goHistory(-1)}
				>
					<span aria-hidden="true">‹</span> Previous payment
				</button>
				<button
					type="button"
					class="button quiet"
					disabled={screen.busy || !canGoForward(screen.history)}
					onclick={() => goHistory(1)}
				>
					Next payment <span aria-hidden="true">›</span>
				</button>
			</nav>
		{/if}

		{#if screen.view === 'table' && screen.queue.length > 0}
			<CategorizeTable
				{screen}
				onreview={() => {
					screen.reviewTicked();
					bulkDialog?.showModal();
				}}
			/>
		{:else if current && screen.choices}
			{#key `${current.id}|${current.status}|${current.donor?.id ?? 0}|${current.suggestionCode ?? ''}`}
				<PaymentEditor
					payment={current}
					choices={screen.choices}
					readOnly={screen.readOnly}
					busy={screen.busy}
					onconfirm={(lines: PaymentLine[], linkPlanId: number | null) => {
						void screen.confirm(current, lines, linkPlanId);
					}}
					onskip={() => {
						screen.move(1);
					}}
					onnotincome={() => {
						void screen.markNotIncome(current);
					}}
					onrestore={() => {
						void screen.restore(current);
					}}
					onmatch={(samePerson: boolean) => {
						void screen.answerMatch(current, samePerson);
					}}
					onchangedonor={() => {
						void openDonor(current);
					}}
				/>
			{/key}
		{:else if screen.filter === 'todo' && screen.month}
			<section class="card done">
				<h2 id="payment-heading" tabindex="-1">
					{monthName(screen.monthKey)} is done: all {screen.month.total} payments are categorized.
				</h2>
				<div class="actions">
					{#if screen.afterMonth && screen.afterMonth.key !== 'categorize'}
						<a
							class="button"
							href={screen.afterMonth.key === 'close'
								? resolve(`/close?month=${screen.monthKey}`)
								: resolve(stepRoutes[screen.afterMonth.key])}
						>
							{screen.afterMonth.label}
						</a>
					{:else if screen.monthWithWork}
						{@const target = screen.monthWithWork}
						<button
							type="button"
							class="button"
							onclick={() => {
								screen.monthKey = key(target);
								void screen.changeView();
							}}
						>
							Next step: categorize {plural(target.todo, 'payment', 'payments')} of
							{monthName(key(target))}
						</button>
					{/if}
					<a class="button secondary" href={resolve('/')}>Home</a>
				</div>
			</section>
		{:else}
			<p class="muted">No payments to show here.</p>
		{/if}
	</div>
{/if}

<ChangeDonorDialog {screen} bind:dialog={donorDialog} />

<ConfirmSimilarDialog {screen} bind:dialog={bulkDialog} />

<style>
	.history {
		display: flex;
		gap: 8px;
		margin-bottom: 8px;
	}

	.column {
		max-width: 760px;
		margin-inline: auto;
	}

	.column.wide {
		max-width: none;
	}

	.top {
		display: flex;
		gap: 12px;
		align-items: center;
	}

	h1 {
		margin: 0;
		font-size: 20px;
	}

	.count {
		font-weight: 400;
		color: var(--text-muted);
	}

	.arrow {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-width: 32px;
		height: 32px;
		padding: 0 8px;
		font-size: 13px;
		white-space: nowrap;
	}

	.arrow [aria-hidden='true'] {
		font-size: 16px;
	}

	.filter {
		position: relative;
		margin-left: auto;
	}

	.panel {
		position: absolute;
		right: 0;
		top: calc(100% + 4px);
		z-index: 1;
		display: grid;
		gap: 10px;
		padding: 12px 14px;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius);
	}

	.panel label {
		display: flex;
		gap: 8px;
		align-items: center;
		justify-content: space-between;
		font-weight: 500;
		white-space: nowrap;
	}

	.progress {
		height: 4px;
		margin: 12px 0 14px;
		background: var(--border-strong);
		border-radius: 2px;
	}

	.progress div {
		height: 4px;
		background: var(--accent);
		border-radius: 2px;
	}

	.saved {
		display: flex;
		gap: 14px;
		align-items: center;
	}

	.saved span {
		flex: 1;
	}

	.done h2 {
		margin-top: 0;
	}
</style>
