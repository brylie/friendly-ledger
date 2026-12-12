<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PaymentEditor from '#lib/components/PaymentEditor.svelte';
	import {
		answerPossibleMatch,
		changeDonor,
		confirmPayments,
		listDonors,
		listMonths,
		listPayments,
		loadChoices,
		monthOfPayment,
		markNotIncome,
		restorePayment,
		undoConfirm,
		type Choices,
		type ConfirmUndo,
		type DonorChoice,
		type MonthSummary,
		type PaymentLine,
		type PaymentView
	} from '#lib/db/categorize.ts';
	import { loadHome } from '#lib/db/home.ts';
	import { appSql } from '#lib/db/sql.ts';
	import { refreshTodo } from '#lib/todo.svelte.ts';
	import { formatDate, monthName } from '#lib/domain/import-plan.ts';
	import { formatCents } from '#lib/domain/money.ts';
	import { formatAmount } from '#lib/domain/import-plan.ts';
	import { nextStep } from '#lib/domain/home.ts';
	import { queueOrder, similarKey, sourceLabel, statusLabel } from '#lib/domain/suggestions.ts';
	import {
		canGoBack,
		canGoForward,
		currentOf,
		emptyHistory,
		step,
		visit,
		type History
	} from '#lib/domain/history.ts';

	// docs/screens/categorize.md: one payment at a time, as a question with answers, and bulk
	// confirm for similar payments.
	type Filter = 'todo' | 'needs_decision' | 'confirmed' | 'excluded' | 'all';

	const filters: { value: Filter; label: string }[] = [
		{ value: 'todo', label: 'To do' },
		{ value: 'needs_decision', label: 'Needs your decision' },
		{ value: 'confirmed', label: 'Confirmed' },
		{ value: 'excluded', label: 'Not income' },
		{ value: 'all', label: 'All' }
	];

	let loaded = $state(false);
	let months = $state<MonthSummary[]>([]);
	let choices = $state<Choices | null>(null);
	let monthKey = $state('');
	let filter = $state<Filter>('todo');
	let view = $state<'one' | 'table'>('one');
	/** Payments ticked in the Table view. They always share one suggestion reason. */
	let ticked = $state<number[]>([]);
	let payments = $state<PaymentView[]>([]);
	let currentId = $state<number | null>(null);
	/** The payments seen in this month and filter, for "‹ Back" and "Forward ›". */
	let history = $state.raw<History>(emptyHistory);
	/** True while the payment shown was opened with Back or Forward: it stays, even outside the filter. */
	let pinned = $state(false);
	let busy = $state(false);
	let error = $state('');
	let saved = $state<{ text: string; undo: ConfirmUndo[] } | null>(null);
	let similar = $state<PaymentView[]>([]);
	let picked = $state<number[]>([]);
	let bulkDialog = $state<HTMLDialogElement>();
	let donorDialog = $state<HTMLDialogElement>();
	let donors = $state<DonorChoice[]>([]);
	/** A donor ID as text, or "new". */
	let donorPick = $state('');
	/** The payment the donor dialog is about. Not `current`, which can change. */
	let donorTarget = $state<PaymentView | null>(null);
	let filterOpen = $state(false);
	/** The step after categorizing, for a month with nothing left to do. */
	let afterMonth = $state<{ key: 'import' | 'categorize' | 'close'; label: string } | null>(null);

	const stepRoutes = { import: '/import', categorize: '/categorize', close: '/close' } as const;

	const key = (month: Pick<MonthSummary, 'year' | 'month'>) =>
		`${month.year}-${String(month.month).padStart(2, '0')}`;
	const month = $derived(months.find((entry) => key(entry) === monthKey) ?? null);
	const monthLabel = $derived(month ? `${monthName(monthKey)} ${month.year}` : '');
	const monthIndex = $derived(months.findIndex((entry) => key(entry) === monthKey));
	/** The share of the month's payments that are done, from 0 to 100. */
	const progress = $derived(
		month && month.total > 0 ? Math.round(((month.total - month.todo) * 100) / month.total) : 0
	);
	/** The next open month with payments to do, for a month that is finished. */
	const monthWithWork = $derived(
		months.find((entry) => !entry.closed && entry.todo > 0 && key(entry) !== monthKey) ?? null
	);

	function matches(payment: PaymentView, wanted: Filter): boolean {
		if (wanted === 'all') return true;
		if (wanted === 'todo')
			return payment.status === 'suggested' || payment.status === 'needs_decision';
		return payment.status === wanted;
	}

	const queue = $derived(queueOrder(payments.filter((payment) => matches(payment, filter))));
	const position = $derived(queue.findIndex((payment) => payment.id === currentId));
	const current = $derived(
		queue[position] ??
			(pinned ? (payments.find((payment) => payment.id === currentId) ?? null) : null)
	);

	// Every payment shown in the one-at-a-time view is remembered for Back and Forward.
	$effect(() => {
		const shown = current?.id;
		if (shown === undefined || view !== 'one') return;
		history = visit(
			untrack(() => history),
			shown
		);
	});
	const closedText = $derived(
		month?.closed
			? `${monthName(monthKey)} is closed. Reopen it from Home to change a payment.`
			: null
	);
	// A payment in a sent letter never changes (D76).
	const readOnly = $derived(
		closedText ?? (current?.inSentLetter ? 'This payment is in a letter that was sent.' : null)
	);

	function plural(count: number, one: string, many: string): string {
		return count === 1 ? `1 ${one}` : `${count} ${many}`;
	}

	function today(): string {
		const now = new Date();
		const pad = (value: number) => String(value).padStart(2, '0');
		return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	}

	/** What Home names as the next step of a month, when Home shows that month's year. */
	async function stepAfter(target: MonthSummary) {
		const home = await loadHome(appSql, today());
		const facts = home.months.find((entry) => entry.month === target.month);
		return home.year === target.year && facts ? nextStep(facts) : null;
	}

	/** Loads the month again and stays at the same place in the queue. */
	async function reload(stayAt = Math.max(position, 0)) {
		months = await listMonths(appSql);
		const target = months.find((entry) => key(entry) === monthKey);
		payments = target ? await listPayments(appSql, target.year, target.month) : [];
		afterMonth = target?.todo === 0 ? await stepAfter(target) : null;
		void refreshTodo();
		ticked = ticked.filter((id) =>
			payments.some((payment) => payment.id === id && payment.status === 'suggested')
		);
		const next = queueOrder(payments.filter((payment) => matches(payment, filter)));
		const keep =
			next.find((payment) => payment.id === currentId) ??
			(pinned ? payments.find((payment) => payment.id === currentId) : undefined);
		currentId = (keep ?? next[Math.min(stayAt, next.length - 1)])?.id ?? null;
	}

	/** Runs one change, then shows the month as it is now. */
	async function run(change: () => Promise<void>, stayAt?: number) {
		busy = true;
		error = '';
		try {
			await change();
			await reload(stayAt);
		} catch (cause) {
			// Messages written for the editor (closed month, lines that do not add up) are shown.
			const reason =
				cause instanceof Error && cause.message.endsWith('.') ? ` ${cause.message}` : '';
			error = `This could not be saved. Nothing was changed.${reason}`;
		} finally {
			busy = false;
		}
		await tick();
		document.querySelector<HTMLElement>('#payment-heading, #table-heading')?.focus();
	}

	onMount(async () => {
		try {
			[months, choices] = await Promise.all([listMonths(appSql), loadChoices(appSql)]);
			// The earliest open month that has payments to do, or else the latest month.
			const first = months.find((entry) => !entry.closed && entry.todo > 0) ?? months.at(-1);
			monthKey = first ? key(first) : '';
			// "?payment=12" opens that payment, in its month, whatever the filter shows.
			const asked = Number(page.url.searchParams.get('payment'));
			const target = asked > 0 ? await monthOfPayment(appSql, asked) : null;
			if (target) {
				monthKey = key(target);
				currentId = asked;
				pinned = true;
			}
			await reload(0);
		} catch {
			error = 'The payments could not be read.';
		} finally {
			loaded = true;
		}
	});

	/** Payments to do in every open month: the number on the sidebar. */
	const allTodo = $derived(months.reduce((sum, entry) => sum + (entry.closed ? 0 : entry.todo), 0));

	/** The count beside the month: "12 to do", or what the filter shows. */
	const countText = $derived.by(() => {
		const count = queue.length;
		const texts: Record<Filter, string> = {
			todo:
				allTodo === (month?.todo ?? 0)
					? `${allTodo} to do`
					: `${month?.todo ?? 0} to do · ${allTodo} in all months`,
			needs_decision: `${count} ${count === 1 ? 'needs' : 'need'} your decision`,
			confirmed: `${count} confirmed`,
			excluded: `${count} not income`,
			all: plural(count, 'payment', 'payments')
		};
		return texts[filter];
	});
	const filterLabel = $derived(filters.find((option) => option.value === filter)?.label ?? '');

	// A click or a focus outside the "Filter" panel closes it, and so does Escape.
	function closeFilter(event: Event) {
		const inside = event.target instanceof Element && event.target.closest('.filter') !== null;
		if (!inside) filterOpen = false;
	}

	function closeFilterOnEscape(event: KeyboardEvent) {
		if (event.key === 'Escape') filterOpen = false;
	}

	function goMonth(step: number) {
		const target = months[monthIndex + step];
		if (!target) return;
		monthKey = key(target);
		void changeView();
	}

	const tickedKey = $derived.by(() => {
		const first = payments.find((payment) => ticked.includes(payment.id));
		return first ? similarKey(first) : null;
	});

	/** Why a row of the table cannot be ticked, or null when it can. */
	function untickable(payment: PaymentView): string | null {
		if (closedText !== null) return 'the month is closed';
		if (payment.inSentLetter) return 'it is in a letter that was sent';
		if (payment.status !== 'suggested') return 'only suggested payments can be confirmed together';
		if (tickedKey !== null && similarKey(payment) !== tickedKey)
			return 'it has another reason than the ticked payments';
		return null;
	}

	function openRow(payment: PaymentView) {
		currentId = payment.id;
		pinned = false;
		view = 'one';
		saved = null;
		similar = [];
	}

	function reviewTicked() {
		similar = payments.filter((payment) => ticked.includes(payment.id));
		openBulk();
	}

	async function changeView() {
		saved = null;
		similar = [];
		ticked = [];
		currentId = null;
		history = emptyHistory;
		pinned = false;
		await run(() => Promise.resolve(), 0);
	}

	function move(by: number) {
		const next = queue[position + by];
		if (next) currentId = next.id;
		pinned = false;
		saved = null;
		similar = [];
	}

	/** "‹ Back" or "Forward ›": the payment seen before or after, whatever its status now. */
	async function goHistory(by: -1 | 1) {
		history = step(history, by);
		currentId = currentOf(history);
		pinned = true;
		saved = null;
		similar = [];
		error = '';
		await tick();
		document.querySelector<HTMLElement>('#payment-heading')?.focus();
	}

	function confirm(payment: PaymentView, lines: PaymentLine[], linkPlanId: number | null) {
		const wasSuggested = payment.status === 'suggested';
		const group = similarKey(payment);
		void run(async () => {
			const undo = await confirmPayments(appSql, [{ paymentId: payment.id, lines, linkPlanId }]);
			// Saved: the screen goes on to the next payment to do. On a failure the payment stays.
			pinned = false;
			saved = { text: 'Saved.', undo };
			// Offered only for an unchanged suggestion: the others get their own suggested lines.
			const unchanged = wasSuggested && lines.every((line) => line.source !== 'user');
			similar = unchanged
				? payments.filter(
						(other) =>
							other.id !== payment.id && other.status === 'suggested' && similarKey(other) === group
					)
				: [];
		});
	}

	function undoSaved() {
		const undo = saved?.undo ?? [];
		void run(async () => {
			await undoConfirm(appSql, undo);
			saved = null;
			similar = [];
			currentId = undo[0]?.paymentId ?? currentId;
		});
	}

	function openBulk() {
		picked = similar.map((payment) => payment.id);
		bulkDialog?.showModal();
	}

	function confirmBulk() {
		const chosen = similar.filter((payment) => picked.includes(payment.id));
		bulkDialog?.close();
		void run(async () => {
			const undo = await confirmPayments(
				appSql,
				chosen.map((payment) => ({
					paymentId: payment.id,
					lines: payment.lines,
					linkPlanId: payment.suggestedPlanId
				}))
			);
			saved = { text: `${plural(undo.length, 'payment', 'payments')} confirmed.`, undo };
			similar = [];
			ticked = [];
		});
	}

	function change(action: (paymentId: number) => Promise<void>, paymentId: number) {
		saved = null;
		similar = [];
		void run(() => action(paymentId));
	}

	async function openDonor(payment: PaymentView) {
		// Busy while the donors load, so the queue cannot move to another payment meanwhile.
		busy = true;
		try {
			donors = await listDonors(appSql);
			donorTarget = payment;
			donorPick = String(payment.donor?.id ?? '');
			donorDialog?.showModal();
		} catch {
			error = 'The donors could not be read.';
		} finally {
			busy = false;
		}
	}

	function saveDonor(payment: PaymentView) {
		const target = donorPick === 'new' ? 'new' : Number(donorPick);
		donorDialog?.close();
		if (donorPick === String(payment.donor?.id ?? '')) return;
		change((id) => changeDonor(appSql, id, target), payment.id);
	}

	function splitText(payment: PaymentView): string {
		return payment.lines
			.map((line) => `${line.accountCode} ${formatCents(line.amountCents)}`)
			.join(' + ');
	}
</script>

<svelte:window
	onpointerdown={closeFilter}
	onfocusin={closeFilter}
	onkeydown={closeFilterOnEscape}
/>

{#if !loaded}
	<h1>Categorize payments</h1>
	<p class="muted">Loading…</p>
{:else if months.length === 0}
	<h1>Categorize payments</h1>
	<div role="alert">
		{#if error}<p class="notice error">{error}</p>{/if}
	</div>
	<p>No payments yet. Import a PayPal file to start.</p>
	<a class="button" href={resolve('/import')}>Import</a>
{:else}
	<div class={['column', { wide: view === 'table' }]}>
		<div class="top">
			<button
				type="button"
				class="button secondary arrow"
				aria-label="Previous month"
				disabled={busy || monthIndex <= 0}
				onclick={() => {
					goMonth(-1);
				}}
			>
				‹
			</button>
			<h1>{monthLabel} <span class="count">· {countText}</span></h1>
			<button
				type="button"
				class="button secondary arrow"
				aria-label="Next month"
				disabled={busy || monthIndex >= months.length - 1}
				onclick={() => {
					goMonth(1);
				}}
			>
				›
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
					{filter === 'todo' ? 'Filter' : `Filter: ${filterLabel}`}
				</button>
				{#if filterOpen}
					<div id="filter-panel" class="panel">
						<label>
							View
							<select bind:value={view} disabled={busy}>
								<option value="one">One at a time</option>
								<option value="table">Table</option>
							</select>
						</label>
						<label>
							Show
							<select bind:value={filter} onchange={changeView} disabled={busy}>
								{#each filters as option (option.value)}
									<option value={option.value}>{option.label}</option>
								{/each}
							</select>
						</label>
					</div>
				{/if}
			</div>
		</div>
		<div class="progress" aria-hidden="true"><div style:width="{progress}%"></div></div>

		<div role="alert">
			{#if error}<p class="notice error">{error}</p>{/if}
		</div>
		<div role="status">
			{#if saved}
				<p class="notice ok saved">
					<span>
						<strong>{saved.text}</strong>
						{#if similar.length > 0}
							{plural(similar.length, 'more payment', 'more payments')} in {monthName(monthKey)}
							{similar.length === 1 ? 'looks' : 'look'} the same.
						{/if}
					</span>
					{#if similar.length > 0}
						<button type="button" class="link" disabled={busy} onclick={openBulk}>
							Review and confirm {similar.length === 1 ? 'it' : `all ${similar.length}`}
						</button>
					{/if}
					<button type="button" class="link" disabled={busy} onclick={undoSaved}>Undo</button>
				</p>
			{/if}
		</div>

		{#if view === 'one'}
			<nav class="history" aria-label="Payments seen">
				<button
					type="button"
					class="button quiet"
					disabled={busy || !canGoBack(history)}
					onclick={() => goHistory(-1)}
				>
					<span aria-hidden="true">‹</span> Back
				</button>
				<button
					type="button"
					class="button quiet"
					disabled={busy || !canGoForward(history)}
					onclick={() => goHistory(1)}
				>
					Forward <span aria-hidden="true">›</span>
				</button>
			</nav>
		{/if}

		{#if view === 'table' && queue.length > 0}
			<section class="card" aria-labelledby="table-heading">
				<h2 id="table-heading" tabindex="-1">{monthLabel}</h2>
				<p class="muted">
					Choose a payer to open the payment. Tick suggested payments that share a reason to confirm
					them together.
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
						{#each queue as payment (payment.id)}
							{@const blocked = untickable(payment)}
							{@const who = payment.payerName ?? payment.payerEmail ?? 'No name'}
							<tr>
								<td>
									<input
										type="checkbox"
										value={payment.id}
										bind:group={ticked}
										disabled={busy || blocked !== null}
										aria-label="Tick the payment from {who} on {formatDate(
											payment.dateLocal
										)}{blocked === null ? '' : `. Not available: ${blocked}`}"
									/>
								</td>
								<td>{formatDate(payment.dateLocal)}</td>
								<td>
									<button
										type="button"
										class="link"
										onclick={() => {
											openRow(payment);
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
						disabled={busy || ticked.length === 0}
						onclick={reviewTicked}
					>
						Review the {ticked.length} ticked
					</button>
				</div>
			</section>
		{:else if current && choices}
			{#key `${current.id}|${current.status}|${current.donor?.id ?? 0}|${current.suggestionCode ?? ''}`}
				<PaymentEditor
					payment={current}
					{choices}
					{readOnly}
					{busy}
					onconfirm={(lines: PaymentLine[], linkPlanId: number | null) => {
						confirm(current, lines, linkPlanId);
					}}
					onskip={() => {
						move(1);
					}}
					onnotincome={() => {
						change((id) => markNotIncome(appSql, id), current.id);
					}}
					onrestore={() => {
						change((id) => restorePayment(appSql, id), current.id);
					}}
					onmatch={(samePerson: boolean) => {
						change((id) => answerPossibleMatch(appSql, id, samePerson), current.donor?.id ?? 0);
					}}
					onchangedonor={() => {
						void openDonor(current);
					}}
				/>
			{/key}
		{:else if filter === 'todo' && month}
			<section class="card done">
				<h2 id="payment-heading" tabindex="-1">
					{monthName(monthKey)} is done: all {month.total} payments are categorized.
				</h2>
				<div class="actions">
					{#if afterMonth && afterMonth.key !== 'categorize'}
						<a
							class="button"
							href={afterMonth.key === 'close'
								? resolve(`/close?month=${monthKey}`)
								: resolve(stepRoutes[afterMonth.key])}
						>
							{afterMonth.label}
						</a>
					{:else if monthWithWork}
						{@const target = monthWithWork}
						<button
							type="button"
							class="button"
							onclick={() => {
								monthKey = key(target);
								void changeView();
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

<dialog bind:this={donorDialog} aria-labelledby="donor-heading">
	<h2 id="donor-heading">Change the donor</h2>
	{#if donorTarget}
		{@const target = donorTarget}
		<p>
			Payment of {formatAmount(target.grossCents, target.currency)} on {formatDate(
				target.dateLocal
			)} from
			{target.payerName ?? target.payerEmail ?? 'no name'}.
		</p>
		<label>
			Donor
			<select bind:value={donorPick}>
				{#each donors as donor (donor.id)}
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
					donorDialog?.close();
				}}
			>
				Cancel
			</button>
			<button
				type="button"
				class="button"
				disabled={donorPick === ''}
				onclick={() => {
					saveDonor(target);
				}}
			>
				Change donor
			</button>
		</div>
	{/if}
</dialog>

<dialog
	bind:this={bulkDialog}
	aria-labelledby="bulk-heading"
	onclose={() => {
		// In the Table view the list comes from the ticked rows, so nothing is left to offer.
		if (view === 'table') similar = [];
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
			{#each similar as payment (payment.id)}
				<tr>
					<td>
						<input
							type="checkbox"
							value={payment.id}
							bind:group={picked}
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
				bulkDialog?.close();
			}}
		>
			Cancel
		</button>
		<button type="button" class="button" disabled={picked.length === 0} onclick={confirmBulk}>
			Confirm {plural(picked.length, 'payment', 'payments')}
		</button>
	</div>
</dialog>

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
		width: 32px;
		height: 32px;
		padding: 0;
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

	input[type='checkbox'] {
		accent-color: var(--accent);
	}
</style>
