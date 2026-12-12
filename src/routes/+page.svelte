<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { backupStatus } from '#lib/backups.ts';
	import { appSql } from '#lib/db/sql.ts';
	import {
		checklist,
		monthState,
		nameOfMonth,
		STATE_LABELS,
		type MonthState
	} from '#lib/domain/home.ts';
	import { lastBackupLine } from '#lib/domain/backups.ts';
	import { HomeScreen, routes, spoken, type Progress } from '#lib/screens/home.svelte.ts';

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

	const screen = new HomeScreen(appSql, today, () => new Date());

	onMount(() => {
		void screen.load(backupStatus);
	});

	const stepMarks: Record<Progress, string> = { done: '✓', now: '→', later: '○' };
	const stepWords: Record<Progress, string> = { done: 'Done:', now: 'Next:', later: 'Later:' };
</script>

{#if screen.failed}
	<h1>Home</h1>
	<p class="notice error" role="alert">
		The database could not be read. Close the app and open it again.
	</p>
{:else if screen.home}
	<header class="top">
		<h1>Tax year {screen.home.year}</h1>
		<p class="muted">Work through one month at a time. Letters go out in January.</p>
	</header>

	<section aria-labelledby="months-heading">
		<h2 id="months-heading" class="visually-hidden">Months</h2>
		<ol class="months">
			{#each screen.home.months as month (month.month)}
				{@const state = monthState(month)}
				<li>
					<button
						type="button"
						class={['chip', state, { current: month === screen.current }]}
						aria-pressed={month === screen.current}
						aria-label={spoken(month)}
						title={spoken(month)}
						onclick={() => {
							screen.chosen = month.month;
						}}
					>
						<span class="mark" aria-hidden="true">{marks[state]}</span>
						{nameOfMonth(month.month).slice(0, 3)}
					</button>
				</li>
			{/each}
		</ol>
	</section>

	{#if screen.current}
		{@const state = monthState(screen.current)}
		<section class="card month" aria-labelledby="current-heading">
			<div class="month-head">
				<h2 id="current-heading">{nameOfMonth(screen.current.month)}</h2>
				<span class={['state', state]}>
					<span aria-hidden="true">{marks[state]}</span>
					{STATE_LABELS[state]}
				</span>
			</div>
			<ol class="steps">
				{#each checklist(screen.current) as step (step.key)}
					{@const progress = screen.progressOf(step)}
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
			{#if screen.next}
				<a
					class="button next"
					href={screen.next.key === 'close'
						? resolve(`/close?month=${screen.monthKey(screen.current.month)}`)
						: resolve(routes[screen.next.key])}
				>
					{screen.next.label}
				</a>
			{:else if screen.current.closed}
				<p class="closed-line">
					This month is closed and sent to the bookkeeper. Reopen it to change a payment.
				</p>
				<button
					type="button"
					class="button secondary"
					disabled={screen.busy}
					onclick={() => {
						// The button shows only for the month in this card.
						if (screen.current) void screen.reopen(screen.current.month);
					}}
				>
					Reopen {nameOfMonth(screen.current.month)}
				</button>
			{/if}
			<div role="status">
				{#if screen.message}
					<p class={['notice', screen.message.kind]}>{screen.message.text}</p>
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
		{#if screen.attention.length === 0}
			<p class="muted">Nothing needs your attention.</p>
		{:else}
			<ul class="rows">
				{#each screen.attention as row (row.title)}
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

	{#if screen.backups}
		<p class="muted backup-line">{lastBackupLine(screen.backups)}</p>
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
