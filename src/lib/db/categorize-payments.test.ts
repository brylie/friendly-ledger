// Runs the Categorize functions that read and decide payments against a real SQLite database
// holding the imported fixture. Expected values come from docs/examples.md section B and
// docs/screens/categorize.md. Donors and Settings changes are in categorize.test.ts.

import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { subscriptionSentence } from '#lib/domain/letter.ts';
import { similarKey } from '#lib/domain/suggestions.ts';
import {
	countTodo,
	listMonths,
	listPayments,
	loadChoices,
	type PaymentView
} from './categorize-read.ts';
import {
	FIXTURE,
	count,
	find,
	importFixture,
	novemberRefund,
	reload
} from './categorize.test-helper.ts';
import { confirmPayments, markNotIncome, restorePayment, undoConfirm } from './categorize.ts';
import { prepareImport, saveImport } from './import.ts';
import type { TestSql } from './test-sql.ts';

let sql: TestSql;
let october: PaymentView[];

beforeEach(async () => {
	sql = await importFixture();
	october = await listPayments(sql, 2026, 10);
});

describe('reading', () => {
	it('lists the months that have payments, with what is left to do', async () => {
		const months = await listMonths(sql);
		expect(months.map((month) => `${month.year}-${month.month}`)).toEqual([
			'2026-10',
			'2026-11',
			'2026-12'
		]);
		expect(months[0]).toMatchObject({ closed: false, total: 12, todo: 12 });
	});

	it('counts the payments still to do in open months, for the sidebar', async () => {
		const months = await listMonths(sql);
		const all = months.reduce((sum, month) => sum + month.todo, 0);
		expect(await countTodo(sql)).toBe(all);

		const payment = find(october, 'FAKE0000000000001');
		await confirmPayments(sql, [{ paymentId: payment.id, lines: payment.lines, linkPlanId: null }]);
		expect(await countTodo(sql)).toBe(all - 1);

		sql.run("UPDATE months SET status = 'closed' WHERE year = 2026 AND month = 10");
		expect(await countTodo(sql)).toBe(all - (months[0]?.todo ?? 0));
	});

	it('B1: shows a Patron payment with its suggested lines, donor and unlinked subscription', () => {
		expect(find(october, 'FAKE0000000000001')).toMatchObject({
			dateLocal: '2026-10-01',
			grossCents: 9000,
			feeCents: -228,
			status: 'suggested',
			suggestionCode: 'price_match',
			subscriptionId: 'I-FAKESUB00001',
			linkedPlanId: null,
			donor: { displayName: 'Margaret Example', isNew: true },
			lines: [
				{ accountCode: '400', classCode: 'magazine', amountCents: 4500, source: 'suggested' },
				{ accountCode: '420', classCode: 'magazine', amountCents: 4500, source: 'suggested' }
			]
		});
	});

	it('loads the accounts, classes and plans the editor can choose', async () => {
		const choices = await loadChoices(sql);
		expect(choices.accounts.map((account) => account.code)).toContain('420.2');
		// Expense accounts are there for payments out, marked as such (D78).
		expect(choices.accounts.find((account) => account.code === '630.41')?.kind).toBe('expense');
		expect(choices.accounts.find((account) => account.code === '420')?.kind).toBe('income');
		expect(choices.classes.map((entry) => entry.code)).toEqual(['magazine', 'web', 'books']);
		expect(choices.plans).toHaveLength(13);
		expect(choices.contributionAccount).toBe('420');
	});
});

describe('confirm and undo', () => {
	it('B1: confirming links the subscription, and undo removes the link it created', async () => {
		const payment = find(october, 'FAKE0000000000001');
		const undo = await confirmPayments(sql, [
			{ paymentId: payment.id, lines: payment.lines, linkPlanId: payment.suggestedPlanId }
		]);
		expect(await reload(sql, 'FAKE0000000000001')).toMatchObject({
			status: 'confirmed',
			linkedPlanId: payment.suggestedPlanId,
			linkedPlanName: 'Patron Subscription - Print'
		});
		expect(undo).toMatchObject([{ status: 'suggested', createdLink: 'I-FAKESUB00001' }]);

		await undoConfirm(sql, undo);
		expect(await reload(sql, 'FAKE0000000000001')).toMatchObject({
			status: 'suggested',
			linkedPlanId: null,
			lines: payment.lines
		});
		expect(count(sql, 'subscriptions')).toBe(0);
	});

	it('undo keeps a link that existed before the confirmation', async () => {
		const payment = find(october, 'FAKE0000000000001');
		sql.run("INSERT INTO subscriptions (subscription_id, plan_id) VALUES ('I-FAKESUB00001', 4)");
		const undo = await confirmPayments(sql, [
			{ paymentId: payment.id, lines: payment.lines, linkPlanId: 4 }
		]);
		expect(undo[0]?.createdLink).toBeNull();
		await undoConfirm(sql, undo);
		expect(count(sql, 'subscriptions')).toBe(1);
	});

	it('B10: refuses lines that do not add up, and changes nothing', async () => {
		const payment = find(october, 'FAKE0000000000001');
		await expect(
			confirmPayments(sql, [
				{ paymentId: payment.id, lines: payment.lines.slice(0, 1), linkPlanId: null }
			])
		).rejects.toThrow('The lines add up to $45.00, not $90.00');
		expect((await reload(sql, 'FAKE0000000000001')).status).toBe('suggested');
	});

	it('saves the editor’s own lines with the source "user"', async () => {
		const payment = find(october, 'FAKE0000000000001');
		await confirmPayments(sql, [
			{
				paymentId: payment.id,
				lines: [{ accountCode: '465', classCode: 'books', amountCents: 9000, source: 'user' }],
				linkPlanId: null
			}
		]);
		expect((await reload(sql, 'FAKE0000000000001')).lines).toEqual([
			{ accountCode: '465', classCode: 'books', amountCents: 9000, source: 'user' }
		]);
		expect(count(sql, 'subscriptions')).toBe(0);
	});

	it('refuses any change in a closed month', async () => {
		const payment = find(october, 'FAKE0000000000001');
		sql.run("UPDATE months SET status = 'closed' WHERE year = 2026 AND month = 10");
		const confirmation = { paymentId: payment.id, lines: payment.lines, linkPlanId: null };
		await expect(confirmPayments(sql, [confirmation])).rejects.toThrow('closed');
		await expect(markNotIncome(sql, payment.id)).rejects.toThrow('closed');
	});
});

describe('refunds follow the payment they take back (examples C1)', () => {
	const refund = () => novemberRefund(sql);

	it('waits for the original, then suggests the same account as a negative line', async () => {
		expect(await refund()).toMatchObject({
			status: 'needs_decision',
			suggestionCode: 'refund_original_not_confirmed',
			lines: []
		});

		const original = find(october, 'FAKE0000000000004');
		const undo = await confirmPayments(sql, [
			{ paymentId: original.id, lines: original.lines, linkPlanId: null }
		]);
		expect(await refund()).toMatchObject({
			status: 'suggested',
			suggestionCode: 'refund',
			suggestionReason:
				'Refund of the $100.00 payment on Oct 3, 2026. It takes back the same accounts.',
			lines: [{ accountCode: '420', classCode: 'magazine', amountCents: -10000 }]
		});

		await undoConfirm(sql, undo);
		expect(await refund()).toMatchObject({
			status: 'needs_decision',
			suggestionCode: 'refund_original_not_confirmed',
			lines: []
		});
	});

	it('leaves a refund alone once the editor has confirmed it', async () => {
		const original = find(october, 'FAKE0000000000004');
		await confirmPayments(sql, [
			{ paymentId: original.id, lines: original.lines, linkPlanId: null }
		]);
		const suggested = await refund();
		await confirmPayments(sql, [
			{ paymentId: suggested.id, lines: suggested.lines, linkPlanId: null }
		]);
		await markNotIncomeIsRefused(original.id);
		expect((await refund()).status).toBe('confirmed');
	});

	// Confirming the original again must not touch a confirmed refund.
	async function markNotIncomeIsRefused(originalId: number): Promise<void> {
		const [again] = (await listPayments(sql, 2026, 10)).filter((entry) => entry.id === originalId);
		if (!again) throw new Error('The original is gone.');
		await confirmPayments(sql, [{ paymentId: again.id, lines: again.lines, linkPlanId: null }]);
	}
});

describe('effect on the letter (examples C1, E4 and F2)', () => {
	it('F2: the seeded wording and plan description make the letter sentence', async () => {
		const choices = await loadChoices(sql);
		const plan = choices.plans.find((entry) => entry.name === 'Patron Subscription - Print');
		expect(
			subscriptionSentence(choices.subscriptionSentence, {
				dateLocal: '2026-11-14',
				paidCents: 9000,
				valueCents: 4500,
				contributionCents: 4500,
				description: plan?.letterDescription ?? ''
			})
		).toBe(
			'This total includes $45.00 from your subscription payment of $90.00 on November 14, 2026. In exchange for that payment you received a one-year Patron print subscription to Western Friend, with an estimated value of $45.00.'
		);
	});

	it('E4: a payment never counts itself, before or after it is confirmed', async () => {
		const payment = find(october, 'FAKE0000000000001');
		expect(payment).toMatchObject({ taxYear: 2026, otherContributionCents: 0 });
		await confirmPayments(sql, [
			{ paymentId: payment.id, lines: payment.lines, linkPlanId: payment.suggestedPlanId }
		]);
		expect((await reload(sql, 'FAKE0000000000001')).otherContributionCents).toBe(0);
	});

	it('C1: counts the donor’s other confirmed payments only, and a refund nets out', async () => {
		const refund = () => novemberRefund(sql);
		const original = find(october, 'FAKE0000000000004');
		expect((await refund()).otherContributionCents).toBe(0);

		const undo = await confirmPayments(sql, [
			{ paymentId: original.id, lines: original.lines, linkPlanId: null }
		]);
		const suggested = await refund();
		expect(suggested.otherContributionCents).toBe(10_000);
		// Another donor's payments are not touched.
		expect(
			find(await listPayments(sql, 2026, 10), 'FAKE0000000000001').otherContributionCents
		).toBe(0);

		await confirmPayments(sql, [
			{ paymentId: suggested.id, lines: suggested.lines, linkPlanId: null }
		]);
		expect((await reload(sql, 'FAKE0000000000004')).otherContributionCents).toBe(-10_000);

		await undoConfirm(sql, undo);
		expect((await refund()).otherContributionCents).toBe(0);
	});

	it("E16: counts a meeting's contribution on 420.2 like any contribution", async () => {
		const original = find(october, 'FAKE0000000000004');
		await confirmPayments(sql, [
			{
				paymentId: original.id,
				lines: original.lines.map((entry) => ({ ...entry, accountCode: '420.2', source: 'user' })),
				linkPlanId: null
			}
		]);
		expect((await novemberRefund(sql)).otherContributionCents).toBe(10_000);
	});
});

describe('a payment in another currency (SPEC 4.1)', () => {
	async function euro(): Promise<PaymentView> {
		const found = (await listPayments(sql, 2026, 11)).find((entry) => entry.currency === 'EUR');
		if (!found) throw new Error('The fixture has no EUR payment in November.');
		return found;
	}

	it('needs a decision and cannot be confirmed', async () => {
		const payment = await euro();
		expect(payment).toMatchObject({
			status: 'needs_decision',
			suggestionCode: 'other_currency',
			suggestionReason: 'Payments in other currencies are not supported yet.',
			lines: []
		});
		const lines: PaymentView['lines'] = [
			{ accountCode: '420', classCode: 'magazine', amountCents: 5000, source: 'user' }
		];
		await expect(
			confirmPayments(sql, [{ paymentId: payment.id, lines, linkPlanId: null }])
		).rejects.toThrow('Payments in other currencies are not supported yet.');
		expect((await euro()).status).toBe('needs_decision');
	});

	it('C5: its refund needs a decision', async () => {
		const payment = await euro();
		const header = readFileSync(FIXTURE, 'utf8').split('\n')[0] ?? '';
		const row = `11/20/2026,09:00:00,America/Los_Angeles,Payment Refund,EUR,-50.00,1.49,-48.51,"1.00",FAKE0000000000090,quinn@example.com,Quinn Abroad,,,0.00,0.00,,${payment.transactionId ?? ''}`;
		const prepared = await prepareImport(sql, `${header}\n${row}\n`);
		if (!prepared.ok) throw new Error('The refund file was not read.');
		await saveImport(sql, 'refund.csv', prepared.plan);

		const refund = find(await listPayments(sql, 2026, 11), 'FAKE0000000000090');
		expect(refund).toMatchObject({
			status: 'needs_decision',
			suggestionCode: 'refund_other_currency',
			lines: []
		});
	});
});

describe('A14: a payment out (D78)', () => {
	async function paymentOut(): Promise<PaymentView> {
		return find(await listPayments(sql, 2026, 12), 'FAKE0000000000042');
	}

	it('needs a decision, has no donor and gives the reason', async () => {
		expect(await paymentOut()).toMatchObject({
			paymentOut: true,
			donor: null,
			grossCents: -4900,
			status: 'needs_decision',
			suggestionReason: 'Payment out of the PayPal balance. Choose the expense account.',
			lines: []
		});
	});

	it('refuses an income account, and confirms an expense account', async () => {
		const payment = await paymentOut();
		const line = (accountCode: string) => ({
			paymentId: payment.id,
			lines: [{ accountCode, classCode: null, amountCents: -4900, source: 'user' as const }],
			linkPlanId: null
		});
		await expect(confirmPayments(sql, [line('420')])).rejects.toThrow('expense account');
		await confirmPayments(sql, [line('630.41')]);
		expect(await paymentOut()).toMatchObject({
			status: 'confirmed',
			lines: [{ accountCode: '630.41', amountCents: -4900 }]
		});
	});
});

describe('bulk confirm', () => {
	it('groups similar payments by code and plan, never by the reason text', async () => {
		const all = [
			...october,
			...(await listPayments(sql, 2026, 11)),
			...(await listPayments(sql, 2026, 12))
		];
		const monthly = all.filter((payment) => payment.subscriptionId === 'I-FAKESUB00003');
		expect(monthly).toHaveLength(3);
		expect(new Set(monthly.map((payment) => similarKey(payment))).size).toBe(1);

		// Two shared prices have no single plan, so the amount keeps them apart.
		expect(
			similarKey({ suggestionCode: 'price_match', suggestedPlanId: null, grossCents: 3900 })
		).not.toBe(
			similarKey({ suggestionCode: 'price_match', suggestedPlanId: null, grossCents: 2000 })
		);
		expect(
			similarKey({ suggestionCode: 'price_match', suggestedPlanId: 4, grossCents: 9000 })
		).toBe(similarKey({ suggestionCode: 'price_match', suggestedPlanId: 4, grossCents: 9600 }));
	});

	it('confirms several payments in one step, links once, and undoes them together', async () => {
		const all = [
			...october,
			...(await listPayments(sql, 2026, 11)),
			...(await listPayments(sql, 2026, 12))
		];
		const monthly = all.filter((payment) => payment.subscriptionId === 'I-FAKESUB00003');
		const undo = await confirmPayments(
			sql,
			monthly.map((payment) => ({
				paymentId: payment.id,
				lines: payment.lines,
				linkPlanId: payment.suggestedPlanId
			}))
		);
		expect(count(sql, 'subscriptions')).toBe(1);
		expect(undo.map((entry) => entry.createdLink)).toEqual(['I-FAKESUB00003', null, null]);

		await undoConfirm(sql, undo);
		expect(count(sql, 'subscriptions')).toBe(0);
		expect(sql.all("SELECT COUNT(*) AS n FROM payments WHERE status = 'confirmed'")).toEqual([
			{ n: 0 }
		]);
	});
});

describe('the reason is built when it is shown (decision D48)', () => {
	it('stores the code and the values, never the sentence', () => {
		const stored = sql.all<{ suggestion_code: string; suggestion_params: string }>(
			"SELECT suggestion_code, suggestion_params FROM payments WHERE suggestion_code = 'price_match' AND gross_cents = 9000 LIMIT 1"
		)[0];
		const values: unknown = JSON.parse(stored?.suggestion_params ?? '{}');
		expect(values).toMatchObject({ amountCents: 9000, valueCents: 4500 });
		expect(values).toHaveProperty('planIds');
	});

	it('uses the new short name of a plan at once, with no new import', async () => {
		const before = october.find((payment) => payment.suggestionCode === 'price_match');
		if (!before) throw new Error('The fixture has no payment matched by price in October.');
		expect(before.suggestionReason).toContain('the Patron print subscription price');
		sql.run(
			"UPDATE plans SET short_name = 'Patron paper plan' WHERE name = 'Patron Subscription - Print'"
		);
		const after = (await listPayments(sql, 2026, 10)).find((payment) => payment.id === before.id);
		expect(after?.suggestionReason).toContain('the Patron paper plan price');
	});
});

describe('other actions', () => {
	it('"Not income" excludes the payment, and it can be restored', async () => {
		const payment = find(october, 'FAKE0000000000001');
		await markNotIncome(sql, payment.id);
		expect((await reload(sql, 'FAKE0000000000001')).status).toBe('excluded');
		await restorePayment(sql, payment.id);
		expect((await reload(sql, 'FAKE0000000000001')).status).toBe('needs_decision');
	});
});
