<script lang="ts">
	import { untrack } from 'svelte';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import type { PaymentView } from '#lib/db/categorize-read.ts';
	import { formatAmount, formatDate } from '#lib/domain/import-plan.ts';
	import { formatCents } from '#lib/domain/money.ts';
	import { sourceLabel as sourceText } from '#lib/domain/suggestions.ts';

	// The "Details" of a payment in the Categorize editor (docs/screens/categorize.md).
	interface Props {
		payment: PaymentView;
	}

	let { payment }: Props = $props();

	// Open from the start when the reason sends the editor to PayPal.
	let detailsOpen = $state(
		untrack(() =>
			['unknown_description', 'recurring_no_price_match'].includes(payment.suggestionCode ?? '')
		)
	);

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

<style>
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
</style>
