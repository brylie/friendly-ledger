<script lang="ts">
	import { untrack } from 'svelte';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import type { Choices, PaymentLine, PaymentView } from '#lib/db/categorize.ts';
	import {
		accountsText,
		answersFor,
		chosenAnswer,
		letterText,
		OTHER,
		paymentKind,
		questionHeading
	} from '#lib/domain/answers.ts';
	import { formatAmount, formatDate } from '#lib/domain/import-plan.ts';
	import { letterEffect } from '#lib/domain/letter.ts';
	import { formatCents, toCents } from '#lib/domain/money.ts';
	import {
		checkSplit,
		sourceLabel as sourceText,
		OTHER_CURRENCY_REASON,
		splitTotalCents
	} from '#lib/domain/suggestions.ts';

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

	interface DraftLine {
		key: number;
		accountCode: string;
		classCode: string;
		amount: string;
		source: PaymentLine['source'];
	}

	/** "$1,250.00" as the text of an amount field: "1250.00". */
	function amountText(cents: number): string {
		return formatCents(cents).replace('$', '').replaceAll(',', '');
	}

	let nextKey = 0;
	function draft(line: Omit<PaymentLine, 'source'>, source: PaymentLine['source']): DraftLine {
		nextKey += 1;
		return {
			key: nextKey,
			accountCode: line.accountCode,
			classCode: line.classCode ?? '',
			amount: amountText(line.amountCents),
			source
		};
	}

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
	// Open from the start when the reason sends the editor to PayPal.
	let detailsOpen = $state(
		untrack(() =>
			['unknown_description', 'recurring_no_price_match'].includes(payment.suggestionCode ?? '')
		)
	);

	function choose(id: string) {
		if (id === OTHER && pick !== OTHER) {
			// Start from the answer chosen before, so a small change is not typed from nothing.
			const before = answers.find((answer) => answer.id === pick);
			if (before) {
				lines = before.lines.map((line) => draft(line, 'user'));
				edited = true;
			}
			if (lines.length === 0) addLine();
		}
		pick = id;
	}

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
	/** The accounts of the split editor: expense accounts for a payment out, income otherwise. */
	const menuAccounts = $derived(
		choices.accounts.filter((entry) => entry.kind === (payment.paymentOut ? 'expense' : 'income'))
	);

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

	function addLine() {
		const code = payment.paymentOut ? (menuAccounts[0]?.code ?? '') : choices.contributionAccount;
		lines.push(
			draft(
				{
					accountCode: code,
					classCode: account(code)?.defaultClass ?? null,
					amountCents: lines.length > 0 && amountsOk ? check.remainingCents : (total ?? 0)
				},
				'user'
			)
		);
		edited = true;
	}

	function removeLine(key: number) {
		lines = lines.filter((line) => line.key !== key);
		edited = true;
	}

	function changeAccount(line: DraftLine) {
		line.classCode = account(line.accountCode)?.defaultClass ?? '';
		edited = true;
	}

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

	function open(url: string) {
		// Opens in the editor's normal browser, where she is signed in to PayPal.
		void openUrl(url);
	}

	const time = $derived.by(() => {
		if (!payment.timeLocal) return '';
		const [hours = '', minutes = ''] = payment.timeLocal.split(':');
		const zone = payment.timeZone === 'America/Los_Angeles' ? 'Pacific' : payment.timeZone;
		return `${Number(hours)}:${minutes} ${zone}`;
	});

	const grossLabel = $derived(formatAmount(payment.grossCents, payment.currency));
	const sourceLabel = $derived(sourceText(payment.lines.map((line) => line.source)));

	// Kept out of the markup: the prose check reads handlers there as text for the editor.
	const PAYPAL = 'https://www.paypal.com';
	const paymentUrl = $derived(
		`${PAYPAL}/activity/payment/${encodeURIComponent(payment.transactionId ?? '')}`
	);
	const subscriptionUrl = $derived(
		`${PAYPAL}/billing/subscriptions/${encodeURIComponent(payment.subscriptionId ?? '')}`
	);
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
		<fieldset class="answers" disabled={readOnly !== null}>
			<legend class="visually-hidden">What the payment was for</legend>
			{#each answers as answer (answer.id)}
				{@const onLetter = letterText(answer.lines, choices.accounts, firstName)}
				<label class={['answer', { chosen: pick === answer.id }]}>
					<input
						type="radio"
						name="answer"
						value={answer.id}
						checked={pick === answer.id}
						onchange={() => {
							choose(answer.id);
						}}
					/>
					<span class="what">
						<span class="title">
							{answer.title}
							{#if payment.status === 'suggested' && answer.id === firstPick}
								<span class="badge">Suggested</span>
							{/if}
						</span>
						<span class="muted small">{accountsText(answer.lines, choices.accounts)}</span>
					</span>
					<span class={['effect', { none: onLetter === 'Not on a letter' }]}>{onLetter}</span>
				</label>
			{/each}
			<label class={['answer', { chosen: pick === OTHER }]}>
				<input
					type="radio"
					name="answer"
					value={OTHER}
					checked={pick === OTHER}
					onchange={() => {
						choose(OTHER);
					}}
				/>
				<span class="what">
					<span class="title">Something else…</span>
					<span class="muted small">Split it across accounts yourself</span>
				</span>
				<span class="effect">
					{pick === OTHER && splitOk ? letterText(chosenLines, choices.accounts, firstName) : ''}
				</span>
			</label>
		</fieldset>

		{#if pick === OTHER}
			<div class="split">
				<table class="list lines">
					<thead>
						<tr>
							<th scope="col">Account</th>
							<th scope="col">Class</th>
							<th scope="col" class="amount">Amount</th>
							<th scope="col"><span class="visually-hidden">Remove</span></th>
						</tr>
					</thead>
					<tbody>
						{#each lines as line, index (line.key)}
							<tr>
								<td>
									<select
										aria-label="Account of line {index + 1}"
										bind:value={line.accountCode}
										disabled={readOnly !== null}
										onchange={() => {
											changeAccount(line);
										}}
									>
										{#each menuAccounts as entry (entry.code)}
											<option value={entry.code}>{entry.code} · {entry.name}</option>
										{/each}
									</select>
								</td>
								<td>
									<select
										aria-label="Class of line {index + 1}"
										bind:value={line.classCode}
										disabled={readOnly !== null}
										onchange={() => {
											edited = true;
										}}
									>
										<option value="">No class</option>
										{#each choices.classes as entry (entry.code)}
											<option value={entry.code}>{entry.name}</option>
										{/each}
									</select>
								</td>
								<td class="amount">
									<input
										type="text"
										inputmode="decimal"
										aria-label="Amount of line {index + 1}"
										aria-invalid={parsed[index] === null}
										bind:value={line.amount}
										disabled={readOnly !== null}
										oninput={() => {
											edited = true;
										}}
									/>
								</td>
								<td>
									{#if readOnly === null}
										<button
											type="button"
											class="button quiet"
											aria-label="Remove line {index + 1}"
											onclick={() => {
												removeLine(line.key);
											}}
										>
											Remove
										</button>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
				{#if readOnly === null}
					<div class="split-foot">
						<button type="button" class="button quiet" onclick={addLine}>+ Add a line</button>
						<div role="status">
							{#if !amountsOk}
								<p class="notice error">
									⚠ An amount is not a number with at most two decimals, such as 45.00.
								</p>
							{:else if check.message}
								<p class="notice error">
									⚠ Left to assign: {formatCents(check.remainingCents)}. {check.message}. Add a line
									for the rest, or choose another answer above.
								</p>
							{:else}
								<p class="muted small">Left to assign: {formatCents(0)}</p>
							{/if}
						</div>
					</div>
				{/if}
			</div>
		{/if}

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

	<details bind:open={detailsOpen}>
		<summary>Details</summary>
		<dl class="facts">
			{#if payment.source !== 'check'}
				<div>
					<dt>PayPal type</dt>
					<dd>{payment.description ?? 'Not given'}{time ? ` · ${time}` : ''}</dd>
				</div>
			{/if}
			{#if payment.payerEmail}
				<div>
					<dt>Email</dt>
					<dd>{payment.payerEmail}</dd>
				</div>
			{/if}
			{#if payment.transactionId}
				<div>
					<dt>Transaction</dt>
					<dd>
						{payment.transactionId} ·
						<button
							type="button"
							class="link"
							onclick={() => {
								open(paymentUrl);
							}}
						>
							Open in PayPal ↗
						</button>
					</dd>
				</div>
			{/if}
			{#if payment.source !== 'check'}
				<div>
					<dt>PayPal fee</dt>
					<dd>
						{formatCents(Math.abs(payment.feeCents))} (does not change the contribution)
					</dd>
				</div>
			{/if}
			{#if payment.subscriptionId}
				<div>
					<dt>Subscription</dt>
					<dd>
						{payment.subscriptionId} ·
						{payment.linkedPlanName
							? `Linked to ${payment.linkedPlanName}`
							: 'Not linked to a plan yet'} ·
						<button
							type="button"
							class="link"
							onclick={() => {
								open(subscriptionUrl);
							}}
						>
							Open subscription ↗
						</button>
					</dd>
				</div>
			{/if}
			{#if payment.refundOf}
				<div>
					<dt>Refund</dt>
					<dd>
						Refund of the {formatAmount(payment.refundOf.grossCents, payment.refundOf.currency)} payment
						on {formatDate(payment.refundOf.dateLocal)}
					</dd>
				</div>
			{/if}
			{#if sourceLabel}
				<div>
					<dt>Source</dt>
					<dd>{sourceLabel}</dd>
				</div>
			{/if}
		</dl>
	</details>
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

	.answers {
		display: grid;
		gap: 8px;
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	.answer {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: 12px;
		align-items: center;
		padding: 12px 16px;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-card);
		cursor: pointer;
	}

	.answer.chosen {
		background: var(--surface-2);
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.answer:has(:focus-visible) {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	.answer input {
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--accent);
	}

	.what {
		display: grid;
		gap: 2px;
	}

	.title {
		font-size: 15px;
		font-weight: 600;
	}

	.badge {
		margin-left: 6px;
		padding: 2px 8px;
		font-size: 12px;
		font-weight: 500;
		color: var(--accent-text);
		background: var(--accent-soft);
		border-radius: 999px;
	}

	.effect {
		font-size: 14px;
		font-weight: 600;
		text-align: right;
	}

	.effect.none {
		font-weight: 400;
		color: var(--text-muted);
	}

	.split {
		padding: 12px 14px;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: var(--radius);
	}

	.split-foot {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: center;
		justify-content: space-between;
		margin-top: 8px;
	}

	.split-foot p {
		margin: 0;
	}

	.lines input {
		width: 110px;
		text-align: right;
	}

	.lines input[aria-invalid='true'] {
		border-color: var(--error-text);
	}

	.lines select {
		max-width: 240px;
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

	details {
		padding-top: 12px;
		border-top: 1px solid var(--border);
	}

	summary {
		font-size: 13px;
		font-weight: 600;
		color: var(--text-muted);
		cursor: pointer;
	}

	.facts {
		display: grid;
		gap: 4px;
		margin: 10px 0 0;
		font-size: 13px;
	}

	.facts div {
		display: grid;
		grid-template-columns: 110px minmax(0, 1fr);
		gap: 12px;
		align-items: baseline;
	}

	dt {
		color: var(--text-muted);
	}

	dd {
		margin: 0;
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
