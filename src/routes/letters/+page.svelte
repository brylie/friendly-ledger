<!-- Year-end letters: who gets a letter and the checklist before sending (docs/screens/letters.md). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import ChecklistMark from '#lib/components/ChecklistMark.svelte';
	import { appSql } from '#lib/db/sql.ts';
	import { formatDate } from '#lib/domain/import-plan.ts';
	import { letterDate } from '#lib/domain/letter.ts';
	import { formatCents } from '#lib/domain/money.ts';
	import { versionName } from '#lib/domain/recipients.ts';
	import { saveExport } from '#lib/save-export.ts';
	import { saveLettersPdf } from '#lib/save-letters.ts';
	import { count, LettersScreen } from '#lib/screens/letters.svelte.ts';

	function today(): string {
		const now = new Date();
		const pad = (value: number) => String(value).padStart(2, '0');
		return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	}

	const screen = new LettersScreen(appSql, today);
	let sendDialog = $state<HTMLDialogElement>();

	onMount(() => {
		void screen.load();
	});

	function markSent(year: number) {
		sendDialog?.close();
		return screen.markSent(year);
	}
</script>

{#if screen.failed}
	<h1>Year-end letters</h1>
	<p class="notice error" role="alert">The letters could not be loaded. Nothing was changed.</p>
	<button type="button" class="button secondary" onclick={() => screen.load()}>Try again</button>
{:else if !screen.view || !screen.checklist}
	<h1>Year-end letters</h1>
	<p class="muted" role="status">Loading the letters…</p>
{:else}
	<div class="title">
		<h1>Year-end letters for {screen.view.year}</h1>
		{#if screen.view.years.length > 1}
			<label class="year">
				<span class="visually-hidden">Tax year</span>
				<select
					value={screen.view.year}
					onchange={(event) => {
						void screen.chooseYear(Number(event.currentTarget.value));
					}}
				>
					{#each screen.view.years as year (year)}
						<option value={year}>{year}</option>
					{/each}
				</select>
			</label>
		{/if}
		<button
			type="button"
			class="button secondary export"
			disabled={screen.exporting}
			aria-describedby="export-help"
			onclick={() => screen.view && screen.exportYear(screen.view.year, saveExport)}
		>
			Export the year
		</button>
	</div>
	<p class="muted" id="export-help">
		"Export the year" saves every categorized payment of {screen.view.year} as an Excel file (.xlsx).
		It has money in and money out, PayPal and checks, one row per split line.
	</p>
	<div role="status">
		{#if screen.message}
			<p class={['notice', screen.message.kind]}>{screen.message.text}</p>
		{/if}
	</div>
	<p class="muted">
		One letter for each donor, with their contribution total for {screen.view.year}. The letters are
		built from the payments you have categorized.
	</p>
	<p>
		Who gets a letter: every donor whose {screen.view.year} contribution total is more than $0.00.
	</p>

	<div class="columns">
		<section class="card checklist" aria-labelledby="before-heading">
			<h2 id="before-heading">Before you send</h2>
			<ul>
				<li>
					{#if screen.checklist.toCategorize > 0}
						<ChecklistMark kind="todo" />
						<div>
							<strong>{count(screen.checklist.toCategorize, 'payment', 'payments')}</strong>
							from {screen.view.year}
							{screen.checklist.toCategorize === 1 ? 'is' : 'are'} not categorized yet. Their contributions
							are not in the totals below. Open Categorize payments, confirm or decide each one, then
							come back here.
							<a href={resolve('/categorize')}>Categorize payments</a>
						</div>
					{:else}
						<ChecklistMark kind="done" />
						<div>All {screen.view.year} payments are categorized.</div>
					{/if}
				</li>

				{#if screen.checklist.missingDescriptions.length > 0}
					{@const n = screen.checklist.missingDescriptions.length}
					<li>
						<ChecklistMark kind="todo" />
						<div>
							<strong>{count(n, 'payment', 'payments')}</strong>
							{n === 1 ? 'includes' : 'include'} a subscription, but the app does not know what the donor
							received. {n === 1 ? 'Its letter' : 'Their letters'} cannot say it. Open the letter to see
							which payment it is.
							<ul class="names">
								{#each screen.checklist.missingDescriptions as entry (entry.id)}
									<li>
										<a
											href={resolve('/letters/[year]/[donor]', {
												year: String(screen.view.year),
												donor: String(entry.donorId)
											})}
										>
											{entry.name}
										</a>
										· {formatCents(entry.paidCents)} on {formatDate(entry.dateLocal)}
									</li>
								{/each}
							</ul>
						</div>
					</li>
				{/if}

				{#if screen.checklist.possibleMatches.length > 0}
					{@const n = screen.checklist.possibleMatches.length}
					<li>
						<ChecklistMark kind="check" />
						<div>
							<strong>{count(n, 'donor', 'donors')}</strong>
							may be the same person as another donor with the same name. One person with two donors gets
							two letters, each with part of the total. Open Categorize payments and answer "Same person"
							or "New donor" for each.
							<ul class="names">
								{#each screen.checklist.possibleMatches as entry (entry.donorId)}
									<li>{entry.name}</li>
								{/each}
							</ul>
							<a href={resolve('/categorize')}>Categorize payments</a>
						</div>
					</li>
				{/if}

				{#if screen.checklist.noAddress > 0}
					{@const n = screen.checklist.noAddress}
					<li>
						<ChecklistMark kind="info" />
						<div>
							<strong>{count(n, 'donor', 'donors')}</strong>
							{n === 1 ? 'has' : 'have'} no address. {n === 1
								? 'Their letter leaves'
								: 'Their letters leave'}
							the address out.
						</div>
					</li>
				{/if}
			</ul>
			<p class={['notice', !screen.blocked && 'ok']}>
				{screen.blocked
					? 'You can read every letter now. Printing waits until the items marked To do are done.'
					: 'The letters are ready.'}
			</p>
		</section>

		<section class="card letters" aria-labelledby="letters-heading">
			{#if screen.view.letters.length === 0}
				<h2 id="letters-heading">No letters yet</h2>
				<p>
					No donor has a contribution in {screen.view.year} yet. Letters appear here when payments are
					categorized as contributions.
				</p>
				<a href={resolve('/categorize')}>Categorize payments</a>
			{:else}
				<h2 id="letters-heading">{count(screen.view.letters.length, 'letter', 'letters')}</h2>
				<p class="muted">Total of all letters: {formatCents(screen.view.totalCents)}</p>
				{@const year = screen.view.year}
				<div class="actions">
					<button
						type="button"
						class="button"
						disabled={screen.busy || screen.blocked || screen.drafts === 0}
						onclick={() => screen.savePdf(year, saveLettersPdf)}
					>
						Save letters for printing (PDF)
					</button>
					<button
						type="button"
						class="button secondary"
						disabled={screen.busy}
						onclick={() => screen.saveRecipients(year, saveExport)}
					>
						Save recipient list (CSV)
					</button>
					<button
						type="button"
						class="button secondary"
						disabled={screen.busy || screen.blocked || screen.drafts === 0}
						onclick={() => sendDialog?.showModal()}
					>
						Mark as sent…
					</button>
				</div>
				{#if screen.drafts === 0}
					<p class="muted">Every {year} letter is sent.</p>
				{/if}
				{#if screen.letterMessage}
					<p
						class={['notice', screen.letterMessage.kind]}
						role={screen.letterMessage.kind === 'error' ? 'alert' : 'status'}
					>
						{screen.letterMessage.text}
					</p>
				{/if}
				<table class="list">
					<thead>
						<tr>
							<th scope="col">Donor</th>
							<th scope="col" class="amount">Contribution total</th>
							<th scope="col">Version</th>
							<th scope="col">Address</th>
							<th scope="col">Status</th>
						</tr>
					</thead>
					<tbody>
						{#each screen.view.letters as letter (letter.donorId)}
							<tr>
								<td>
									<a
										href={resolve('/letters/[year]/[donor]', {
											year: String(screen.view.year),
											donor: String(letter.donorId)
										})}
									>
										{letter.name}
									</a>
								</td>
								<td class="amount">{formatCents(letter.totalCents)}</td>
								<td>{versionName(letter.version)}</td>
								<td>{letter.hasAddress ? 'Yes' : 'None'}</td>
								<td>{letter.sentAt === null ? 'Draft' : `Sent on ${formatDate(letter.sentAt)}`}</td>
							</tr>
						{/each}
					</tbody>
				</table>
				<p class="muted">Open a letter to read it as it will be printed.</p>
			{/if}
		</section>
	</div>

	<dialog bind:this={sendDialog} aria-labelledby="send-heading">
		<h2 id="send-heading">Mark {count(screen.drafts, 'letter', 'letters')} as sent?</h2>
		<p>
			Each letter keeps the copy it has now, dated today, {letterDate(today())}. A sent letter never
			changes, and its payments can no longer be changed on Categorize payments. This cannot be
			undone.
		</p>
		<div class="actions">
			<button
				type="button"
				class="button"
				disabled={screen.busy}
				onclick={() => markSent(screen.view?.year ?? 0)}
			>
				Mark as sent
			</button>
			<button type="button" class="button secondary" onclick={() => sendDialog?.close()}>
				Cancel
			</button>
		</div>
	</dialog>
{/if}

<style>
	.title {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: baseline;
	}

	.export {
		margin-left: auto;
	}

	.columns {
		display: grid;
		grid-template-columns: minmax(260px, 1fr) 2fr;
		gap: 20px;
		align-items: start;
		margin-top: 16px;
	}

	/* A wide table scrolls inside its card, not the whole page. */
	.columns > * {
		min-width: 0;
	}

	.letters {
		overflow-x: auto;
	}

	@media (width < 900px) {
		.columns {
			grid-template-columns: 1fr;
		}
	}

	.checklist > ul {
		margin: 0 0 12px;
		padding: 0;
		list-style: none;
	}

	.checklist > ul > li {
		display: flex;
		gap: 10px;
		padding: 8px 0;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin: 12px 0;
	}

	.names {
		margin: 6px 0;
		padding-left: 18px;
	}
</style>
