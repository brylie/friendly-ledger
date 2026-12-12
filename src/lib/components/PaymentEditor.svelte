<script lang="ts">
	import { untrack } from 'svelte';
	import type { Choices, PaymentLine, PaymentView } from '#lib/db/categorize-read.ts';
	import {
		answersFor,
		chosenAnswer,
		OTHER,
		paymentKind,
		questionHeading
	} from '#lib/domain/answers.ts';
	import { formatAmount, formatDate } from '#lib/domain/import-plan.ts';
	import { letterEffect } from '#lib/domain/letter.ts';
	import { formatCents, toCents } from '#lib/domain/money.ts';
	import { checkSplit, OTHER_CURRENCY_REASON, splitTotalCents } from '#lib/domain/suggestions.ts';
	import { draft, type DraftLine } from '#lib/components/draft-line.ts';
	import PaymentAnswers from '#lib/components/PaymentAnswers.svelte';
	import PaymentDetails from '#lib/components/PaymentDetails.svelte';

	// One payment of the Categorize screen, as a question with answers
	// (docs/screens/categorize.md). The page does the saving; this component only edits.
	interface Props {
		payment: PaymentView;
		choices: Choices;
		/** Why the payment cannot be changed, or null when it can. */
		readOnly: string | null;
		busy: boolean;
		onconfirm: (lines: PaymentLine[], linkPlanId: number | null) => void;
		onskip: () => void;
		onnotincome: () => void;
		onrestore: () => void;
		onmatch: (samePerson: boolean) => void;
		onchangedonor: () => void;
	}

	let {
		payment,
		choices,
		readOnly,
		busy,
		onconfirm,
		onskip,
		onnotincome,
		onrestore,
		onmatch,
		onchangedonor
	}: Props = $props();

	function parse(amount: string): number | null {
		try {
			return toCents(amount);
		} catch {
			return null;
		}
	}

	// null: a payment in another currency, which cannot be confirmed.
	const total = $derived(splitTotalCents(payment));
	const isRefund = $derived(
		payment.refundOf !== null || (payment.suggestionCode ?? '').startsWith('refund')
	);

	const answers = $derived(
		answersFor({
			totalCents: total ?? 0,
			dateLocal: payment.dateLocal,
			suggestionCode: payment.suggestionCode,
			paymentOut: payment.paymentOut,
			refundLines: isRefund && payment.status === 'suggested' ? payment.lines : null,
			accounts: choices.accounts,
			plans: choices.plans,
			planPrices: choices.planPrices,
			contributionAccount: choices.contributionAccount,
			organizationAccount: choices.organizationAccount
		})
	);

	// The page shows a new editor for each payment, so the first values are all that is needed.
	const firstPick = untrack(() => chosenAnswer(answers, payment.lines));
	/** The chosen answer: an answer's ID, OTHER, or null while nothing is chosen. */
	let pick = $state(firstPick);
	/** The lines of "Something else…". */
	let lines = $state<DraftLine[]>(
		untrack(() => payment.lines.map((line) => draft(line, line.source)))
	);
	let edited = $state(false);
	let planChoice = $state(untrack(() => String(payment.suggestedPlanId ?? '')));
	let moreOpen = $state(false);

	const parsed = $derived(lines.map((line) => parse(line.amount)));
	const amountsOk = $derived(parsed.every((cents) => cents !== null));
	const check = $derived(
		checkSplit(
			total ?? 0,
			parsed.map((cents) => ({ amountCents: cents ?? 0 }))
		)
	);

	/** The lines Confirm will save. */
	const chosenLines = $derived.by((): PaymentLine[] => {
		if (pick === null) return [];
		if (pick === OTHER) {
			return lines.map((line, index) => ({
				accountCode: line.accountCode,
				classCode: line.classCode === '' ? null : line.classCode,
				amountCents: parsed[index] ?? 0,
				source: edited ? 'user' : line.source
			}));
		}
		// An answer that was there already keeps where its lines came from.
		if (pick === firstPick) return payment.lines;
		const answer = answers.find((entry) => entry.id === pick);
		return (answer?.lines ?? []).map((line) => ({ ...line, source: 'user' as const }));
	});

	const canLink = $derived(payment.subscriptionId !== null && payment.linkedPlanId === null);
	const linkPlanId = $derived(canLink && planChoice !== '' ? Number(planChoice) : null);
	const linkPlan = $derived(choices.plans.find((plan) => plan.id === linkPlanId) ?? null);
	const splitOk = $derived(pick !== OTHER || (amountsOk && check.canConfirm));
	const canConfirm = $derived(
		readOnly === null && !busy && total !== null && pick !== null && splitOk
	);
	const isTodo = $derived(payment.status === 'suggested' || payment.status === 'needs_decision');
	const showAnswers = $derived(total !== null && payment.status !== 'excluded');

	function account(code: string) {
		return choices.accounts.find((entry) => entry.code === code);
	}

	const firstName = $derived((payment.donor?.displayName ?? '').split(' ')[0] ?? '');
	const effect = $derived(
		letterEffect(
			chosenLines.map((line) => ({
				letterRole: account(line.accountCode)?.letterRole ?? 'none',
				amountCents: line.amountCents
			})),
			payment.otherContributionCents
		)
	);
	/** "Casey's 2026 total with this payment: $45.00." Only with a donor and an answer. */
	const yearTotal = $derived.by(() => {
		if (pick === null || payment.donor === null || !splitOk) return null;
		const who = firstName === '' ? 'The donor' : firstName;
		return `${who}'s ${payment.taxYear} total with this payment: ${formatCents(effect.newTotalCents)}.`;
	});

	const heading = $derived(
		questionHeading({
			status: payment.status,
			grossCents: payment.grossCents,
			currency: payment.currency,
			suggestionCode: payment.suggestionCode,
			paymentOut: payment.paymentOut,
			refundOf: payment.refundOf,
			planShortName:
				choices.plans.find((plan) => plan.id === (payment.linkedPlanId ?? payment.suggestedPlanId))
					?.shortName ?? null
		})
	);

	function confirm() {
		if (canConfirm) onconfirm(chosenLines, linkPlanId);
	}

	// Cmd+Enter confirms from anywhere. Plain Enter confirms only when the focus is not in a
	// field, a menu or on a button, so typing an amount never confirms by accident. An answer
	// is not such a field: Enter on it confirms.
	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') moreOpen = false;
		if (event.key !== 'Enter' || event.defaultPrevented) return;
		if (document.querySelector('dialog[open]')) return;
		const target = event.target instanceof HTMLElement ? event.target : null;
		const inControl =
			target !== null &&
			target.closest('input:not([type="radio"]), select, textarea, button, a, summary') !== null;
		if (event.metaKey || !inControl) {
			event.preventDefault();
			confirm();
		}
	}

	// A click or a focus anywhere outside the "More" menu closes it.
	function closeMore(event: Event) {
		const inside = event.target instanceof Element && event.target.closest('.more') !== null;
		if (!inside) moreOpen = false;
	}

	const grossLabel = $derived(formatAmount(payment.grossCents, payment.currency));
</script>

<svelte:window {onkeydown} onpointerdown={closeMore} onfocusin={closeMore} />

<article class="card" aria-labelledby="payment-heading">
	<header>
		<div>
			<p class="muted small">{formatDate(payment.dateLocal)} · {paymentKind(payment)}</p>
			<p class="payer">{payment.payerName ?? payment.payerEmail ?? 'No payer name'}</p>
			<p class="muted small donor">
				{#if payment.donor === null}
					No donor: nobody is named for this payment.
				{:else if payment.donor.possibleMatch}
					Possible match: {payment.donor.possibleMatch.displayName}
					{payment.donor.possibleMatch.email ? `(${payment.donor.possibleMatch.email})` : ''}
					<button
						type="button"
						class="button quiet"
						disabled={busy}
						onclick={() => {
							onmatch(true);
						}}
					>
						Same person
					</button>
					<button
						type="button"
						class="button quiet"
						disabled={busy}
						onclick={() => {
							onmatch(false);
						}}
					>
						New donor
					</button>
				{:else}
					{payment.donor.isNew ? 'New donor' : 'Existing donor'}
					{#if payment.refundOf}
						· A refund keeps the donor of the payment it takes back.
					{:else}
						·
						<button
							type="button"
							class="link"
							disabled={busy || readOnly !== null}
							onclick={onchangedonor}
						>
							Change<span class="visually-hidden">&nbsp;the donor</span>
						</button>
					{/if}
				{/if}
			</p>
		</div>
		<p class="amount-big">{grossLabel}</p>
	</header>

	{#if readOnly}
		<p class="notice">{readOnly}</p>
	{/if}

	<div class="question">
		<h2 id="payment-heading" tabindex="-1">{heading}</h2>
		{#if payment.suggestionReason && payment.status !== 'excluded'}
			<p class="muted">{payment.suggestionReason}</p>
		{/if}
		{#if total === null}
			<p class="notice warn">⚠ This payment cannot be confirmed. {OTHER_CURRENCY_REASON}</p>
		{/if}
	</div>

	{#if showAnswers}
		<PaymentAnswers
			{payment}
			{choices}
			{answers}
			{readOnly}
			{total}
			{firstPick}
			{firstName}
			{chosenLines}
			{splitOk}
			{parsed}
			{amountsOk}
			{check}
			bind:pick
			bind:lines
			bind:edited
		/>

		<p class="muted small total" role="status">{yearTotal ?? ''}</p>

		{#if canLink && readOnly === null}
			<label class="plan">
				Plan for this subscription
				<select bind:value={planChoice}>
					<option value="">Not linked yet</option>
					{#each choices.plans as plan (plan.id)}
						<option value={String(plan.id)}>{plan.shortName}</option>
					{/each}
				</select>
			</label>
			{#if linkPlan !== null}
				<p class="muted small">
					Confirming also links this subscription to {linkPlan.shortName}, so renewals match
					automatically.
				</p>
			{/if}
		{/if}
	{/if}

	<footer class="actions">
		{#if payment.status === 'excluded'}
			<button type="button" class="button" disabled={busy || readOnly !== null} onclick={onrestore}>
				Restore
			</button>
		{:else}
			<button type="button" class="button main" disabled={!canConfirm} onclick={confirm}>
				{linkPlanId === null ? 'Confirm' : 'Confirm and link subscription'}
			</button>
		{/if}
		<button type="button" class="button secondary" disabled={busy} onclick={onskip}>
			{isTodo ? 'Skip' : 'Continue'}
		</button>
		<span class="muted small">⌘↩ confirms</span>
		{#if readOnly === null && isTodo && payment.source !== 'check'}
			<div class="more">
				<button
					type="button"
					class="button quiet"
					aria-expanded={moreOpen}
					aria-controls="more-actions"
					onclick={() => {
						moreOpen = !moreOpen;
					}}
				>
					More ▾
				</button>
				{#if moreOpen}
					<div id="more-actions" class="popover">
						<button type="button" class="button quiet" disabled={busy} onclick={onnotincome}>
							Not income
						</button>
					</div>
				{/if}
			</div>
		{/if}
	</footer>

	<PaymentDetails {payment} />
</article>

<style>
	article {
		display: grid;
		gap: 16px;
	}

	article > * {
		margin: 0;
	}

	header {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 20px;
	}

	header p {
		margin: 0;
	}

	.small {
		font-size: 13px;
	}

	.payer {
		margin-top: 4px;
		font-size: 18px;
		font-weight: 600;
	}

	.donor {
		margin-top: 2px;
	}

	.amount-big {
		font-size: 28px;
		font-weight: 700;
		white-space: nowrap;
	}

	h2 {
		margin: 0;
		font-size: 22px;
		font-weight: 600;
	}

	.question p {
		margin: 6px 0 0;
	}

	.total:empty {
		display: none;
	}

	.plan {
		display: grid;
		gap: 4px;
		max-width: 360px;
		font-weight: 500;
	}

	/* Confirm stays in view at the bottom of the window while the answers scroll (#55). */
	footer {
		position: sticky;
		bottom: 0;
		z-index: 1;
		align-items: center;
		padding-block: 8px;
		background: var(--surface);
	}

	.main {
		padding-inline: 26px;
		font-weight: 600;
	}

	.more {
		position: relative;
		margin-left: auto;
	}

	.popover {
		position: absolute;
		right: 0;
		bottom: calc(100% + 4px);
		z-index: 1;
		display: grid;
		min-width: 150px;
		padding: 4px;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius);
	}

	.popover .button {
		justify-content: flex-start;
		text-align: left;
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
