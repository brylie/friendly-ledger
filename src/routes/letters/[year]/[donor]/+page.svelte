<!-- Letter preview: one donor's letter as it will be printed (docs/screens/letter-preview.md). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import LetterText from '#lib/components/LetterText.svelte';
	import { appSql } from '#lib/db/sql.ts';
	import { formatDate } from '#lib/domain/import-plan.ts';
	import { formatCents } from '#lib/domain/money.ts';
	import { saveLettersPdf } from '#lib/save-letters.ts';
	import { LetterScreen } from '#lib/screens/letter.svelte.ts';

	function today(): string {
		const now = new Date();
		const pad = (value: number) => String(value).padStart(2, '0');
		return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	}

	const screen = new LetterScreen(appSql, today);
	let highlight = $state(true);

	const year = $derived(Number(page.params.year));
	const donorId = $derived(Number(page.params.donor));

	// Loads again when "Previous letter" or "Next letter" changes the address.
	$effect(() => {
		void screen.load(year, donorId);
	});
</script>

<p class="crumb"><a href={resolve('/letters')}>Back to letters</a></p>

{#if screen.failed}
	<h1>Letter</h1>
	<p class="notice error" role="alert">The letter could not be loaded. Nothing was changed.</p>
	<button type="button" class="button secondary" onclick={() => screen.load(year, donorId)}>
		Try again
	</button>
{:else if screen.missing}
	<h1>Letter</h1>
	<p class="notice">This donor is not in the app any more.</p>
{:else if !screen.view}
	<h1>Letter</h1>
	<p class="muted" role="status">Loading the letter…</p>
{:else if !screen.view.letter}
	<h1>{screen.view.name}</h1>
	<p>
		{screen.view.name} gets no {screen.view.year} letter. Their contribution total is
		{formatCents(screen.view.summary.totalCents)}.
	</p>
{:else}
	{@const letter = screen.view.letter}
	<div class="layout">
		<aside class="panel" aria-labelledby="donor-heading">
			<h1 id="donor-heading">{screen.view.name}</h1>
			{#if screen.view.sentAt}
				<p class="notice ok">
					Sent on {formatDate(screen.view.sentAt)}. This letter keeps the copy it was sent with.
					Changes to the donor or to Settings do not change it.
				</p>
			{/if}
			{#if letter.incomplete}
				{@const missing = screen.view.summary.missingDescriptions}
				<div class="notice error">
					<p>
						This letter is not complete. {missing.length === 1
							? 'A payment includes'
							: `${missing.length} payments include`} a subscription, but the app does not know what the
						donor received:
					</p>
					<ul>
						{#each missing as payment (payment.id)}
							<li>{formatCents(payment.paidCents)} on {formatDate(payment.dateLocal)}</li>
						{/each}
					</ul>
				</div>
			{:else if screen.view.summary.version === 2}
				<p>
					Version 2: includes a subscription. The letter says what the donor received for each
					payment that includes one.
				</p>
			{:else}
				<p>Version 1: contributions only.</p>
			{/if}
			<p>
				Contribution total for {screen.view.year}:
				<strong>{formatCents(screen.view.summary.totalCents)}</strong>
			</p>

			<table class="list counted">
				<caption class="visually-hidden">Payments counted</caption>
				<thead>
					<tr>
						<th scope="col">Date</th>
						<th scope="col" class="amount">Paid</th>
						<th scope="col" class="amount">Contribution</th>
					</tr>
				</thead>
				<tbody>
					{#each screen.view.summary.payments as payment (payment.id)}
						<tr>
							<td>
								{formatDate(payment.dateLocal)}
								{#if payment.isRefund}<span class="muted small">Refund</span>{/if}
								{#if payment.refunded}<span class="muted small">
										Refunded in part or in full
									</span>{/if}
							</td>
							<td class="amount">{formatCents(payment.paidCents)}</td>
							<td class="amount">{formatCents(payment.contributionCents)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
			<p class="muted">Only categorized payments are counted.</p>

			<label class="toggle">
				<input type="checkbox" bind:checked={highlight} />
				Highlight what the app fills in
			</label>

			<div class="sources">
				<h2>Where each part comes from</h2>
				<p>
					<strong>Donor:</strong> the name, the greeting, and the address when one was typed in.
				</p>
				<p>
					<strong>Categorized payments:</strong> the contribution total, and for version 2 each payment
					that includes a subscription.
				</p>
				<p>
					<strong>Settings:</strong> the heading, the organization's name and EIN, the closing paragraph
					and the signer.
				</p>
				<p><strong>Price list:</strong> what the donor received, for version 2.</p>
			</div>

			{#if screen.view.summary.version === 2}
				<p class="notice warn">
					<strong>Check with the accountant:</strong> the wording for payments that include a subscription
					is new.
				</p>
			{/if}

			<div class="pdf">
				<button
					type="button"
					class="button"
					disabled={screen.busy || screen.view.blocked}
					onclick={() => screen.savePdf(saveLettersPdf)}
				>
					Save PDF
				</button>
				{#if screen.view.blocked}
					<p class="muted">
						You can save the PDF when the items marked To do on Year-end letters are done.
					</p>
				{/if}
				{#if screen.message}
					<p
						class={['notice', screen.message.kind]}
						role={screen.message.kind === 'error' ? 'alert' : 'status'}
					>
						{screen.message.text}
					</p>
				{/if}
			</div>

			<nav class="actions" aria-label="Other letters">
				{#if screen.view.previousDonorId === null}
					<button type="button" class="button secondary" disabled>Previous letter</button>
				{:else}
					<a
						class="button secondary"
						href={resolve('/letters/[year]/[donor]', {
							year: String(year),
							donor: String(screen.view.previousDonorId)
						})}
					>
						Previous letter
					</a>
				{/if}
				{#if screen.view.nextDonorId === null}
					<button type="button" class="button secondary" disabled>Next letter</button>
				{:else}
					<a
						class="button secondary"
						href={resolve('/letters/[year]/[donor]', {
							year: String(year),
							donor: String(screen.view.nextDonorId)
						})}
					>
						Next letter
					</a>
				{/if}
			</nav>
		</aside>

		<article class="paper" aria-label="Letter to {screen.view.name}">
			<header>
				<p class="heading">{letter.heading}</p>
			</header>
			<p><LetterText paragraph={letter.date} {highlight} /></p>
			{#if letter.address}
				<p class="address">
					{#each letter.address as line, index (index)}
						<LetterText paragraph={line} {highlight} /><br />
					{/each}
				</p>
			{/if}
			<p><LetterText paragraph={letter.greeting} {highlight} /></p>
			{#each letter.body as paragraph, index (index)}
				<p><LetterText {paragraph} {highlight} /></p>
			{/each}
			<p>{letter.signOff}</p>
			<div class="signature" aria-hidden="true"></div>
			<p class="signer">{letter.signerName}<br />{letter.signerTitle}</p>
		</article>
	</div>
{/if}

<style>
	.layout {
		display: grid;
		grid-template-columns: minmax(260px, 340px) 1fr;
		gap: 24px;
		align-items: start;
	}

	@media (width < 900px) {
		.layout {
			grid-template-columns: 1fr;
		}
	}

	.counted {
		margin-bottom: 4px;
		font-size: 14px;
	}

	.small {
		display: block;
		font-size: 13px;
	}

	.toggle {
		display: flex;
		gap: 8px;
		align-items: center;
		margin: 16px 0;
	}

	.sources {
		padding: 12px 14px;
		font-size: 14px;
		background: var(--surface-2);
		border-radius: var(--radius);
	}

	.sources h2 {
		font-size: 15px;
	}

	.sources p {
		margin: 0 0 6px;
	}

	.panel .notice.warn {
		margin-top: 16px;
	}

	.panel .actions,
	.pdf {
		margin-top: 16px;
	}

	/* The letter is always printed dark on white, in both themes. */
	.paper {
		max-width: 680px;
		padding: 56px 64px;
		font-family: var(--font-letter);
		font-size: 15px;
		line-height: 1.55;
		color: var(--paper-text);
		background: var(--paper-bg);
		border: 1px solid var(--paper-rule);
		border-radius: 4px;
	}

	.paper header {
		margin-bottom: 24px;
		padding-bottom: 12px;
		text-align: center;
		border-bottom: 1px solid var(--paper-rule);
	}

	.heading {
		margin: 0;
		font-size: 30px;
		font-weight: 700;
	}

	.signature {
		height: 48px;
	}
</style>
