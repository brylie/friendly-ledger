<script lang="ts">
	// docs/screens/checks.md. The screen's state and actions are in #lib/screens/ (D83).
	import { onMount } from 'svelte';
	import CheckTable from '#lib/components/CheckTable.svelte';
	import DepositHeader from '#lib/components/DepositHeader.svelte';
	import { focusDate } from '#lib/components/focus-date.ts';
	import { appSql } from '#lib/db/sql.ts';
	import { balanceLabel } from '#lib/domain/checks.ts';
	import { formatDate } from '#lib/domain/import-plan.ts';
	import { formatCents } from '#lib/domain/money.ts';
	import { ChecksScreen } from '#lib/screens/checks.svelte.ts';

	const screen = new ChecksScreen(appSql);
	let deleteDialog = $state<HTMLDialogElement>();
	/** Escape hides the tip of the "?" until the pointer or the focus comes back. */
	let tipHidden = $state(false);

	// Escape hides the tip of the "?", wherever the focus is (WCAG 1.4.13).
	function hideTipOnEscape(event: KeyboardEvent) {
		if (event.key === 'Escape') tipHidden = true;
	}

	onMount(() => {
		void screen.load();
	});

	function startBatch() {
		screen.startBatch();
		focusDate('deposit-date');
	}

	async function remove() {
		await screen.remove();
		deleteDialog?.close();
	}
</script>

<svelte:window onkeydown={hideTipOnEscape} />

{#if screen.draft}
	{@const draft = screen.draft}
	{@const balance = screen.balance}
	<DepositHeader {screen} bind:tipHidden />

	<div
		class={['band', { ok: balance.matches === true, warn: balance.matches === false }]}
		role="status"
	>
		<div>
			<span class="label">Checks entered</span>
			<span class="figure">{formatCents(balance.totalCents)}</span>
		</div>
		<!-- Text that is not an amount: the line beside Save asks for one instead. -->
		{#if !screen.expectedInvalid}
			<p>
				<strong>{balance.matches === true ? '✓' : ''} {balance.title}</strong>
				{balance.text}
			</p>
		{/if}
	</div>

	{#if screen.error}
		<p class="notice error" role="alert">{screen.error}</p>
	{/if}

	<CheckTable {screen} />

	<div class="actions">
		<button
			type="button"
			class={['button', { secondary: screen.saveAnyway }]}
			disabled={!screen.canSave}
			onclick={() => screen.save()}
		>
			{screen.saveLabel}
		</button>
		<button
			type="button"
			class="button secondary"
			disabled={screen.busy}
			onclick={() => {
				screen.cancel();
			}}
		>
			Cancel
		</button>
		{#if draft.id !== null}
			<button
				type="button"
				class="button quiet"
				disabled={screen.busy}
				onclick={() => deleteDialog?.showModal()}
			>
				Delete this deposit
			</button>
		{/if}
		<span class="muted">
			{screen.saveLine}
		</span>
	</div>

	<dialog bind:this={deleteDialog} aria-labelledby="delete-heading">
		<h2 id="delete-heading">Delete this deposit?</h2>
		<p>The deposit and its checks are removed. This cannot be undone.</p>
		<div class="actions">
			<button type="button" class="button" disabled={screen.busy} onclick={remove}>
				Delete deposit
			</button>
			<button type="button" class="button secondary" onclick={() => deleteDialog?.close()}>
				Keep it
			</button>
		</div>
	</dialog>
{:else}
	<header class="top">
		<div>
			<h1>Record checks</h1>
			<p class="muted">
				Enter the checks of one bank deposit together. The app compares them with the deposit on the
				bank statement.
			</p>
		</div>
		<button
			type="button"
			class="button"
			disabled={!screen.loaded || screen.choices === null}
			onclick={startBatch}
		>
			New deposit
		</button>
	</header>

	{#if screen.error}
		<p class="notice error" role="alert">{screen.error}</p>
	{/if}
	{#if screen.saved}
		<p class="notice ok" role="status">✓ {screen.saved}</p>
	{/if}

	{#if !screen.loaded}
		<p class="muted">Loading…</p>
	{:else if screen.batches.length === 0}
		<p class="card">No deposits yet. Start one with New deposit.</p>
	{:else}
		<section class="card" aria-labelledby="batches-heading">
			<h2 id="batches-heading">Deposits</h2>
			<table class="list">
				<thead>
					<tr>
						<th scope="col">Deposit date</th>
						<th scope="col" class="amount">Checks</th>
						<th scope="col" class="amount">Checks entered</th>
						<th scope="col" class="amount">Bank statement</th>
						<th scope="col">Compared</th>
						<th scope="col"><span class="visually-hidden">Open</span></th>
					</tr>
				</thead>
				<tbody>
					{#each screen.batches as batch (batch.id)}
						{@const compared = batch.expectedCents !== null}
						{@const matches = batch.totalCents === batch.expectedCents}
						<tr>
							<td>{formatDate(batch.depositDate)}</td>
							<td class="amount">{batch.checks}</td>
							<td class="amount">{formatCents(batch.totalCents)}</td>
							<td class="amount">
								{batch.expectedCents === null ? 'Not entered' : formatCents(batch.expectedCents)}
							</td>
							<td class={{ matches: compared && matches, off: compared && !matches }}>
								{#if compared}{matches ? '✓' : '⚠'}{/if}
								{balanceLabel(batch.expectedCents, batch.totalCents)}
							</td>
							<td>
								<button
									type="button"
									class="button quiet"
									aria-label={`Open the deposit of ${formatDate(batch.depositDate)}`}
									onclick={() => screen.openBatch(batch.id)}
								>
									Open
								</button>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/if}
{/if}

<style>
	.top {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 24px;
		margin-bottom: 18px;
	}

	.top p {
		margin: 4px 0 0;
	}

	.band {
		display: flex;
		align-items: center;
		gap: 24px;
		margin-bottom: 18px;
		padding: 14px 18px;
		border-radius: var(--radius-card);
		background: var(--accent-soft);
	}

	.band.ok {
		background: var(--ok-bg);
		color: var(--ok-text);
	}

	.band.warn {
		background: var(--warn-bg);
		color: var(--warn-text);
	}

	.band div {
		display: grid;
	}

	.band .label {
		font-size: 12px;
		font-weight: 600;
	}

	.band .figure {
		font-size: 22px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.band p {
		flex: 1;
		margin: 0;
		padding-left: 20px;
		border-left: 1px solid var(--border-strong);
	}

	.matches {
		color: var(--ok-text);
	}

	.off {
		color: var(--warn-text);
	}
</style>
