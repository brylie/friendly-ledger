<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { backupStatus } from '#lib/backups.ts';
	import { reopenMonth } from '#lib/db/close.ts';
	import { loadHome, type HomeView } from '#lib/db/home.ts';
	import { appSql } from '#lib/db/sql.ts';
	import {
		checklist,
		currentMonth,
		monthLine,
		monthState,
		nameOfMonth,
		nextStep,
		STATE_LABELS,
		type MonthFacts,
		type MonthState,
		type Step,
		type StepKey
	} from '#lib/domain/home.ts';
	import { backupWarning, lastBackupLine, type FolderStatus } from '#lib/domain/backups.ts';

	let home = $state.raw<HomeView | null>(null);
	let failed = $state(false);
	/** The backup folders (D74). null until read, or when they could not be read. */
	let backups = $state.raw<FolderStatus[] | null>(null);
	/** The month the editor chose in the row of months. null: the month she is working on. */
	let chosen = $state<number | null>(null);

	const routes = {
		import: '/import',
		categorize: '/categorize',
		checks: '/checks',
		close: '/close'
	} as const satisfies Record<StepKey, string>;

	/** The message after reopening a month. */
	let message = $state<{ text: string; kind: 'ok' | 'error' } | null>(null);
	let busy = $state(false);

	// A shape for each state, so the state never depends on color alone.
	const marks: Record<MonthState, string> = {
		closed: '✓',
		in_progress: '◐',
		to_do: '●',
		not_started: '○'
	};

	function today(): string {
		const now = new Date();
		const pad = (value: number) => String(value).padStart(2, '0');
		return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	}

	onMount(async () => {
		try {
			home = await loadHome(appSql, today());
		} catch {
			failed = true;
		}
		backups = await backupStatus().catch(() => null);
	});

	/** "2026-11": a month of the tax year shown, for the Close month screen's address. */
	function monthKey(month: number): string {
		const year = home?.year ?? Number(today().slice(0, 4));
		return `${year}-${String(month).padStart(2, '0')}`;
	}

	async function reopen(month: number): Promise<void> {
		if (!home) return;
		busy = true;
		message = null;
		try {
			await reopenMonth(appSql, home.year, month);
			home = await loadHome(appSql, today());
			chosen = month;
			message = { text: `${nameOfMonth(month)} is open again.`, kind: 'ok' };
		} catch {
			message = { text: 'The month could not be reopened. Nothing was changed.', kind: 'error' };
		}
		busy = false;
	}

	const working = $derived(home ? currentMonth(home.months) : null);
	const current = $derived(home?.months.find((month) => month.month === chosen) ?? working);
	const next = $derived(current ? nextStep(current) : null);

	type Progress = 'done' | 'now' | 'later';

	/** Done, the next step (the button under the list is its action), or a later step. */
	function progressOf(step: Step): Progress {
		if (step.done) return 'done';
		return step.key === next?.key ? 'now' : 'later';
	}

	const stepMarks: Record<Progress, string> = { done: '✓', now: '→', later: '○' };
	const stepWords: Record<Progress, string> = { done: 'Done:', now: 'Next:', later: 'Later:' };

	/** "October, to do, 12 to categorize": what a screen reader hears for a month. */
	function spoken(month: MonthFacts): string {
		const state = STATE_LABELS[monthState(month)].toLowerCase();
		return [nameOfMonth(month.month), state, monthLine(month)].filter(Boolean).join(', ');
	}

	const backupHelp = $derived(backups ? backupWarning(backups, new Date()) : null);

	// Exceptions only: what the steps of a month do not cover.
	const attention = $derived.by(() => {
		if (!home) return [];
		const { unlinkedSubscriptions, possibleMatches, batchesOff } = home.attention;
		const one = (count: number, single: string, many: string) =>
			`${count} ${count === 1 ? single : many}`;
		return [
			{
				count: possibleMatches,
				title: one(possibleMatches, 'possible duplicate donor', 'possible duplicate donors'),
				text: 'Check whether they are the same person.',
				// Opens the payment whose card asks "Same person" or "New donor".
				route:
					home.attention.matchPaymentId === null
						? routes.categorize
						: (`/categorize?payment=${home.attention.matchPaymentId}` as const),
				action: 'Open payment'
			},
			{
				count: unlinkedSubscriptions,
				title: one(
					unlinkedSubscriptions,
					'PayPal subscription is not linked to a plan',
					'PayPal subscriptions are not linked to a plan'
				),
				text: 'Its payment is confirmed, but two plans share the price. Choose the plan on the payment.',
				route: routes.categorize,
				action: 'Open payments'
			},
			{
				count: batchesOff,
				title: one(
					batchesOff,
					'deposit does not match the bank statement',
					'deposits do not match the bank statement'
				),
				text: 'A missing check or a typing mistake is the usual cause.',
				route: routes.checks,
				action: 'Open checks'
			},
			{
				count: backupHelp ? 1 : 0,
				title: 'Backups need a look',
				text: backupHelp ?? '',
				// Opens Settings at its Backups section.
				route: '/settings#backups' as const,
				action: 'Open Settings'
			}
		].filter((row) => row.count > 0);
	});
</script>

{#if failed}
	<h1>Home</h1>
	<p class="notice error" role="alert">
		The database could not be read. Close the app and open it again.
	</p>
{:else if home}
	<header class="top">
		<h1>Tax year {home.year}</h1>
		<p class="muted">Work through one month at a time. Letters go out in January.</p>
	</header>

	<section aria-labelledby="months-heading">
		<h2 id="months-heading" class="visually-hidden">Months</h2>
		<ol class="months">
			{#each home.months as month (month.month)}
				{@const state = monthState(month)}
				<li>
					<button
						type="button"
						class={['chip', state, { current: month === current }]}
						aria-pressed={month === current}
						aria-label={spoken(month)}
						title={spoken(month)}
						onclick={() => {
							chosen = month.month;
						}}
					>
						<span class="mark" aria-hidden="true">{marks[state]}</span>
						{nameOfMonth(month.month).slice(0, 3)}
					</button>
				</li>
			{/each}
		</ol>
	</section>

	{#if current}
		{@const state = monthState(current)}
		<section class="card month" aria-labelledby="current-heading">
			<div class="month-head">
				<h2 id="current-heading">{nameOfMonth(current.month)}</h2>
				<span class={['state', state]}>
					<span aria-hidden="true">{marks[state]}</span>
					{STATE_LABELS[state]}
				</span>
			</div>
			<ol class="steps">
				{#each checklist(current) as step (step.key)}
					{@const progress = progressOf(step)}
					<li class={progress} aria-current={progress === 'now' ? 'step' : undefined}>
						<span class="mark" aria-hidden="true">{stepMarks[progress]}</span>
						<span class="visually-hidden">{stepWords[progress]}</span>
						{step.label}
						{#if step.key === 'close' && !step.done}
							<span class="muted">· After the steps above</span>
						{/if}
					</li>
				{/each}
			</ol>
			{#if next}
				<a
					class="button next"
					href={next.key === 'close'
						? resolve(`/close?month=${monthKey(current.month)}`)
						: resolve(routes[next.key])}
				>
					{next.label}
				</a>
			{:else if current.closed}
				<p class="closed-line">
					This month is closed and sent to the bookkeeper. Reopen it to change a payment.
				</p>
				<button
					type="button"
					class="button secondary"
					disabled={busy}
					onclick={() => reopen(current.month)}
				>
					Reopen {nameOfMonth(current.month)}
				</button>
			{/if}
			<div role="status">
				{#if message}
					<p class={['notice', message.kind]}>{message.text}</p>
				{/if}
			</div>
		</section>
	{:else}
		<section class="card month" aria-labelledby="start-heading">
			<h2 id="start-heading">No payments yet</h2>
			<a class="button next" href={resolve('/import')}>Next step: import a PayPal file</a>
		</section>
	{/if}

	<section class="card attention" aria-labelledby="attention-heading">
		<h2 id="attention-heading">Needs your attention</h2>
		{#if attention.length === 0}
			<p class="muted">Nothing needs your attention.</p>
		{:else}
			<ul class="rows">
				{#each attention as row (row.title)}
					<li>
						<span class="what">
							<strong>{row.title}</strong>
							<span class="muted">{row.text}</span>
						</span>
						<a class="button secondary" href={resolve(row.route)}>{row.action}</a>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if backups}
		<p class="muted backup-line">{lastBackupLine(backups)}</p>
	{/if}
{:else}
	<h1>Home</h1>
	<p class="muted">Loading…</p>
{/if}

<style>
	.top {
		margin-bottom: 20px;
	}

	.top p {
		margin: 4px 0 0;
	}

	.next {
		display: inline-block;
		margin-top: 16px;
		padding: 12px 18px;
		font-weight: 600;
	}

	.closed-line {
		margin: 16px 0 12px;
	}

	.notice {
		margin-top: 16px;
	}

	.months {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 0 0 20px;
		padding: 0;
		list-style: none;
	}

	.chip {
		display: inline-flex;
		gap: 6px;
		align-items: center;
		padding: 6px 12px;
		font: inherit;
		font-size: 14px;
		color: var(--text-muted);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 999px;
		cursor: pointer;
	}

	.chip.closed,
	.chip.in_progress,
	.chip.to_do {
		color: var(--text);
	}

	.chip.current {
		font-weight: 600;
		color: var(--text);
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.closed .mark,
	.state.closed {
		color: var(--ok-text);
	}

	.in_progress .mark,
	.to_do .mark,
	.state.in_progress,
	.state.to_do {
		color: var(--warn-text);
	}

	.month {
		padding: 24px 28px;
	}

	.month-head {
		display: flex;
		gap: 12px;
		align-items: baseline;
	}

	.month h2 {
		margin: 0;
		font-size: 24px;
	}

	.state {
		font-size: 13px;
		font-weight: 600;
		color: var(--text-muted);
	}

	.steps,
	.rows {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.steps {
		margin-top: 16px;
		font-size: 16px;
	}

	.steps li {
		padding: 6px 0;
	}

	.steps .mark {
		display: inline-block;
		width: 1.4em;
		font-weight: 700;
	}

	.steps .done .mark {
		color: var(--ok-text);
	}

	.steps .now {
		font-weight: 600;
	}

	.steps .now .mark {
		color: var(--accent);
	}

	.steps .later {
		color: var(--text-muted);
	}

	.backup-line {
		margin-top: 16px;
	}

	.attention {
		padding: 0;
	}

	.attention h2,
	.attention > p {
		margin: 0;
		padding: 14px 20px;
	}

	.attention h2 {
		font-size: 15px;
	}

	.attention > p {
		padding-top: 0;
	}

	.rows li {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 12px 20px;
		border-top: 1px solid var(--border);
	}

	.what {
		flex: 1;
		display: grid;
		gap: 2px;
	}

	.what .muted {
		font-size: 13px;
	}
</style>
