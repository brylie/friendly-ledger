<!-- Close a month: totals, the export preview, export and close (docs/screens/close-month.md). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { appSql } from '#lib/db/sql.ts';
	import { notIncomeLine } from '#lib/domain/close-month.ts';
	import { previewRow, SHEET_COLUMNS } from '#lib/domain/coded-sheet.ts';
	import { formatCents } from '#lib/domain/money.ts';
	import { saveExport } from '#lib/save-export.ts';
	import { CloseScreen } from '#lib/screens/close.svelte.ts';

	function today(): string {
		const now = new Date();
		const pad = (value: number) => String(value).padStart(2, '0');
		return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	}

	const screen = new CloseScreen(appSql, today);
	const monthParam = $derived(page.url.searchParams.get('month'));

	// Load again when the address names another month.
	$effect(() => {
		void screen.load(monthParam);
	});

	/** The reason with the screen that fixes it. */
	const reasons = $derived(
		(screen.view?.reasons ?? []).map((text) => ({
			text,
			href: resolve('/categorize'),
			link: 'Categorize payments'
		}))
	);
</script>

{#if screen.failed}
	<h1>Close month</h1>
	<p class="notice error" role="alert">
		The database could not be read. Close the app and open it again.
	</p>
{:else if !screen.view}
	<h1>Close month</h1>
	<p class="muted">Loading…</p>
{:else if screen.view.payments === 0}
	<a class="back" href={resolve('/')}>‹ Home</a>
	<h1>Close {screen.view.label}</h1>
	<p class="muted">{screen.view.label} has no payments yet.</p>
{:else}
	{@const view = screen.view}
	<header class="top">
		<div>
			<a class="back" href={resolve('/')}>‹ Home</a>
			<h1>Close {view.label}</h1>
			<p class="muted">{screen.line}</p>
		</div>
		<div class="actions">
			<button
				type="button"
				class="button secondary"
				disabled={screen.busy || !screen.canExport}
				onclick={() => void screen.exportSheet(saveExport)}
			>
				Export .xlsx
			</button>
			{#if view.closed}
				<button
					type="button"
					class="button"
					disabled={screen.busy}
					onclick={() => void screen.reopen()}
				>
					Reopen {screen.name}
				</button>
			{:else}
				<button
					type="button"
					class="button"
					disabled={screen.busy || reasons.length > 0}
					aria-describedby={reasons.length > 0 ? 'close-reasons' : undefined}
					onclick={() => void screen.close()}
				>
					Close {screen.name}
				</button>
			{/if}
		</div>
	</header>

	<div role="status">
		{#if screen.message}
			<p class={['notice', screen.message.kind]}>{screen.message.text}</p>
		{/if}
		{#if reasons.length > 0}
			<ul id="close-reasons" class="reasons">
				{#each reasons as reason (reason.text)}
					<li class="notice warn">
						<span><span aria-hidden="true">⚠</span> {reason.text}</span>
						<a href={reason.href}>{reason.link}</a>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	{#if !view.closed && view.deposits === 0}
		<p class="notice">
			No deposits are recorded for {screen.name}. If checks came in, record them before closing.
			<a class="after-text" href={resolve('/checks')}>Record checks</a>
		</p>
	{/if}

	<div class="panels">
		<section class="card totals" aria-labelledby="totals-heading">
			<h2 id="totals-heading">{screen.name} totals</h2>
			<dl>
				{#each view.totals.accounts as total (total.accountCode)}
					<div>
						<dt>{total.accountCode} · {view.accountNames[total.accountCode] ?? ''}</dt>
						<dd>{formatCents(total.cents)}</dd>
					</div>
				{/each}
				<div class="fees">
					<dt>PayPal fees</dt>
					<dd>{formatCents(view.totals.feeCents)}</dd>
				</div>
			</dl>
			<p class="muted small">
				PayPal payments only. Checks stay in the bank sheet of the workbook.
			</p>
		</section>

		<section class="card preview" aria-labelledby="preview-heading">
			<div class="preview-head">
				<h2 id="preview-heading">Export preview</h2>
				<span class="muted small">
					{view.rows.length}
					{view.rows.length === 1 ? 'row' : 'rows'}
				</span>
			</div>
			{#if view.toCategorize > 0}
				<p class="muted small">The preview shows only the payments categorized so far.</p>
			{/if}
			<div class="scroll">
				<table class="list">
					<thead>
						<tr>
							{#each SHEET_COLUMNS as column (column)}
								<th scope="col" class={{ number: column === 'amount' || column === 'PayPal fee' }}>
									{column}
								</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each view.rows as row, index (`${index}-${row.from}`)}
							{@const cells = previewRow(row)}
							<tr class={{ split: row.split }}>
								<td>{cells[0]}</td>
								<td>{cells[1]}</td>
								<td>{cells[2]}</td>
								<td>{cells[3]}</td>
								<td class="number">{cells[4]}</td>
								<td class="number">{cells[5]}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<p class="muted small">
				Split lines start with ":: split ::" and carry no fee, as in your current sheet.
			</p>
			{#if view.notIncome > 0}
				<p class="muted small">{notIncomeLine(view.notIncome)}</p>
			{/if}
		</section>
	</div>
{/if}

<style>
	.top {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 24px;
		margin-bottom: 16px;
	}

	.top p {
		margin: 4px 0 0;
	}

	.back {
		font-size: 13px;
		font-weight: 600;
		text-decoration: none;
	}

	.after-text {
		margin-left: 0.3em;
	}

	.reasons {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.reasons li {
		display: flex;
		justify-content: space-between;
		gap: 16px;
	}

	.panels {
		display: flex;
		gap: 20px;
		align-items: flex-start;
	}

	.totals {
		flex: none;
		width: 280px;
	}

	.totals dl {
		margin: 0;
	}

	.totals dl div {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 5px 0;
	}

	.totals dt {
		color: var(--text-muted);
	}

	.totals dd {
		margin: 0;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.totals .fees {
		margin-top: 4px;
		border-top: 1px solid var(--border);
	}

	.preview {
		flex: 1;
		min-width: 0;
	}

	.preview-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}

	.scroll {
		max-height: 60vh;
		overflow: auto;
	}

	/* Compact, so all six columns fit beside the totals in a window 1280 wide. */
	.scroll table {
		font-size: 13px;
	}

	.scroll :is(th, td) {
		padding: 6px 8px;
		white-space: nowrap;
	}

	/* The names and categories wrap; dates, classes and amounts stay on one line. */
	.scroll td:nth-child(2),
	.scroll td:nth-child(3) {
		white-space: normal;
	}

	.number {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	tr.split td {
		color: var(--text-muted);
		background: var(--surface-2);
	}

	.small {
		font-size: 13px;
	}
</style>
