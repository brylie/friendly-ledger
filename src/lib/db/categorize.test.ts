// Runs the Categorize functions that change a payment's donor, and that suggest again after a
// change in Settings, against a real SQLite database holding the imported fixture. Expected
// values come from docs/examples.md and docs/screens/categorize.md. Reading and deciding
// payments are in categorize-payments.test.ts.

import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { answersFor, chosenAnswer, OTHER } from '#lib/domain/answers.ts';
import { listPayments, loadChoices, type PaymentView } from './categorize-read.ts';
import {
	FIXTURE,
	count,
	find,
	importFixture,
	novemberRefund,
	reload
} from './categorize.test-helper.ts';
import {
	answerPossibleMatch,
	changeDonor,
	confirmPayments,
	listDonors,
	resuggestOpenPayments
} from './categorize.ts';
import { prepareImport, saveImport } from './import.ts';
import { saveAccountSetting, savePlanLetterDescription, savePlanPrice } from './reference.ts';
import { createTestSql, type TestSql } from './test-sql.ts';

let sql: TestSql;
let october: PaymentView[];

beforeEach(async () => {
	sql = await importFixture();
	october = await listPayments(sql, 2026, 10);
});

describe('donor answers', () => {
	it('A12: "Same person" moves the email and payments to the existing donor', async () => {
		const [match] = sql.all<{ id: number; possible_match_donor_id: number }>(
			'SELECT id, possible_match_donor_id FROM donors WHERE possible_match_donor_id IS NOT NULL'
		);
		if (!match) throw new Error('The fixture has no possible match.');
		const donors = count(sql, 'donors');
		const payments = sql.all<{ n: number }>(
			'SELECT COUNT(*) AS n FROM payments WHERE donor_id IN (?, ?)',
			[match.id, match.possible_match_donor_id]
		)[0]?.n;

		await answerPossibleMatch(sql, match.id, true);
		expect(count(sql, 'donors')).toBe(donors - 1);
		expect(
			sql.all('SELECT COUNT(*) AS n FROM payments WHERE donor_id = ?', [
				match.possible_match_donor_id
			])
		).toEqual([{ n: payments }]);
		expect(
			sql.all('SELECT COUNT(*) AS n FROM donor_emails WHERE donor_id = ?', [
				match.possible_match_donor_id
			])
		).toEqual([{ n: 2 }]);
	});

	it('A12: "New donor" keeps both donors and stops asking', async () => {
		const [match] = sql.all<{ id: number }>(
			'SELECT id FROM donors WHERE possible_match_donor_id IS NOT NULL'
		);
		const donors = count(sql, 'donors');
		await answerPossibleMatch(sql, match?.id ?? 0, false);
		expect(count(sql, 'donors')).toBe(donors);
		expect(
			sql.all('SELECT COUNT(*) AS n FROM donors WHERE possible_match_donor_id IS NOT NULL')
		).toEqual([{ n: 0 }]);
	});
});

describe('"Change" on the donor line', () => {
	it('lists the donors by name, with an email', async () => {
		const donors = await listDonors(sql);
		const names = donors.map((donor) => donor.displayName);
		expect(names).toContain('Margaret Example');
		expect(names).toEqual(
			[...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
		);
		expect(donors.find((donor) => donor.displayName === 'Margaret Example')?.email).toMatch(
			/@example\.com$/
		);
	});

	it('moves one payment to another donor and leaves the email where it was', async () => {
		const payment = find(october, 'FAKE0000000000004');
		const margaret = find(october, 'FAKE0000000000001').donor;
		const before = payment.donor;
		if (!margaret || !before) throw new Error('The fixture payments have donors.');
		const emails = count(sql, 'donor_emails');

		await changeDonor(sql, payment.id, margaret.id);
		const moved = await reload(sql, 'FAKE0000000000004');
		expect(moved.donor).toMatchObject({ id: margaret.id, displayName: 'Margaret Example' });
		expect(moved).toMatchObject({ status: payment.status, lines: payment.lines });
		expect(count(sql, 'donor_emails')).toBe(emails);
		expect(sql.all('SELECT id FROM donors WHERE id = ?', [before.id])).toHaveLength(1);
	});

	it('makes a new donor named after the payer', async () => {
		const payment = find(october, 'FAKE0000000000004');
		const donors = count(sql, 'donors');
		await changeDonor(sql, payment.id, 'new');
		const moved = await reload(sql, 'FAKE0000000000004');
		expect(count(sql, 'donors')).toBe(donors + 1);
		expect(moved.donor?.id).not.toBe(payment.donor?.id);
		expect(moved.donor).toMatchObject({ displayName: payment.payerName, isNew: true });
	});

	it('keeps a confirmed payment confirmed, and refuses a closed month', async () => {
		const payment = find(october, 'FAKE0000000000004');
		const margaret = find(october, 'FAKE0000000000001').donor;
		if (!margaret) throw new Error('The fixture payment has a donor.');
		await confirmPayments(sql, [{ paymentId: payment.id, lines: payment.lines, linkPlanId: null }]);
		await changeDonor(sql, payment.id, margaret.id);
		expect(await reload(sql, 'FAKE0000000000004')).toMatchObject({
			status: 'confirmed',
			donor: { id: margaret.id },
			lines: [{ accountCode: '420', amountCents: 10_000 }]
		});

		sql.run("UPDATE months SET status = 'closed' WHERE year = 2026 AND month = 10");
		await expect(changeDonor(sql, payment.id, 'new')).rejects.toThrow('This month is closed.');
	});

	it('a refund imported later goes to the donor the payment was moved to', async () => {
		const [header = '', ...rows] = readFileSync(FIXTURE, 'utf8').split('\n');
		const refundRow = rows.find((row) => row.includes('FAKE0000000000015')) ?? '';
		sql = createTestSql();
		const first = await prepareImport(
			sql,
			[header, ...rows.filter((row) => row !== refundRow)].join('\n')
		);
		if (!first.ok) throw new Error('The file was not read.');
		await saveImport(sql, 'first.csv', first.plan);
		const all = await listPayments(sql, 2026, 10);
		const margaret = find(all, 'FAKE0000000000001').donor;
		if (!margaret) throw new Error('The fixture payment has a donor.');
		await changeDonor(sql, find(all, 'FAKE0000000000004').id, margaret.id);

		const second = await prepareImport(sql, `${header}\n${refundRow}\n`);
		if (!second.ok) throw new Error('The refund file was not read.');
		expect(second.plan.newDonors).toHaveLength(0);
		await saveImport(sql, 'refund.csv', second.plan);
		expect((await novemberRefund(sql)).donor?.id).toBe(margaret.id);
	});

	it('moves the refund of the payment with it (examples C1)', async () => {
		const payment = find(october, 'FAKE0000000000004');
		const margaret = find(october, 'FAKE0000000000001').donor;
		if (!margaret) throw new Error('The fixture payment has a donor.');
		const refund = await novemberRefund(sql);
		await expect(changeDonor(sql, refund.id, margaret.id)).rejects.toThrow(
			'This is a refund. Change the donor of the payment it takes back, and the refund moves with it.'
		);

		await changeDonor(sql, payment.id, margaret.id);
		expect((await novemberRefund(sql)).donor?.id).toBe(margaret.id);

		sql.run("UPDATE months SET status = 'closed' WHERE year = 2026 AND month = 11");
		await expect(changeDonor(sql, payment.id, 'new')).rejects.toThrow(
			'A refund of this payment is in a closed month. Reopen that month first.'
		);
		expect((await reload(sql, 'FAKE0000000000004')).donor?.id).toBe(margaret.id);
	});
});

describe('a change in Settings and the payments that are not confirmed', () => {
	/** The answer Categorize shows as chosen for a payment, built the way the screen builds it. */
	async function shownAnswer(payment: PaymentView): Promise<string | null> {
		const choices = await loadChoices(sql);
		const answers = answersFor({
			totalCents: payment.grossCents,
			dateLocal: payment.dateLocal,
			suggestionCode: payment.suggestionCode,
			refundLines: null,
			accounts: choices.accounts,
			plans: choices.plans,
			planPrices: choices.planPrices,
			contributionAccount: choices.contributionAccount,
			organizationAccount: choices.organizationAccount
		});
		return chosenAnswer(answers, payment.lines);
	}

	function suggestedContribution(): PaymentView {
		const found = october.find(
			(entry) =>
				entry.suggestionCode === 'one_time' &&
				entry.lines.length === 1 &&
				entry.lines[0]?.accountCode === '420'
		);
		if (!found) throw new Error('The fixture has no suggested contribution in October.');
		return found;
	}

	it('changes nothing when Settings did not change', async () => {
		const snapshot = async () =>
			[...(await listPayments(sql, 2026, 10)), ...(await listPayments(sql, 2026, 11))].map(
				(entry) => ({
					id: entry.id,
					status: entry.status,
					code: entry.suggestionCode,
					reason: entry.suggestionReason,
					plan: entry.suggestedPlanId,
					lines: entry.lines
				})
			);
		const before = await snapshot();
		await resuggestOpenPayments(sql);
		expect(await snapshot()).toEqual(before);
	});

	it('suggests again after the price of a plan changes', async () => {
		// B1: $90.00, suggested as the Patron print subscription.
		const before = find(october, 'FAKE0000000000001');
		await savePlanPrice(sql, before.suggestedPlanId ?? 0, '2026-01-01', {
			part: 'price',
			input: '96'
		});
		const after = await reload(sql, 'FAKE0000000000001');
		// $90.00 is no longer a price, so the app asks instead of keeping the old split.
		expect(after).toMatchObject({ status: 'needs_decision', lines: [] });
		expect(after.suggestionCode).not.toBe('price_match');
		expect(await shownAnswer(after)).toBeNull();

		await savePlanPrice(sql, before.suggestedPlanId ?? 0, '2026-01-01', {
			part: 'price',
			input: '90'
		});
		const back = await reload(sql, 'FAKE0000000000001');
		expect(back).toMatchObject({ status: 'suggested', suggestionCode: 'price_match' });
		expect(back.lines).toEqual(before.lines);
	});

	it('I8: keeps the old price for an open payment dated before a new price starts', async () => {
		// B1: $90.00 on an October 2026 payment. The new price starts on January 1, 2027.
		const before = find(october, 'FAKE0000000000001');
		await savePlanPrice(sql, before.suggestedPlanId ?? 0, '2027-01-01', {
			part: 'price',
			input: '96'
		});
		const after = await reload(sql, 'FAKE0000000000001');
		expect(after).toMatchObject({ status: 'suggested', suggestionCode: 'price_match' });
		expect(after.lines).toEqual(before.lines);
	});

	it('moves a suggested contribution to the new account, with an answer that fits', async () => {
		const before = suggestedContribution();
		await saveAccountSetting(sql, 'contribution_account', '420.31');
		const after = await reload(sql, before.transactionId ?? '');
		expect(after.status).toBe('suggested');
		expect(after.lines.map((line) => line.accountCode)).toEqual(['420.31']);
		expect(await shownAnswer(after)).not.toBe(OTHER);
	});

	it('leaves a confirmed payment and a line the editor entered as they are', async () => {
		const confirmed = find(october, 'FAKE0000000000001');
		const edited = suggestedContribution();
		await confirmPayments(sql, [
			{ paymentId: confirmed.id, lines: confirmed.lines, linkPlanId: null }
		]);
		sql.run(`UPDATE allocations SET source = 'user' WHERE payment_id = ${edited.id}`);
		await savePlanPrice(sql, confirmed.suggestedPlanId ?? 0, '2026-01-01', {
			part: 'price',
			input: '96'
		});
		await saveAccountSetting(sql, 'contribution_account', '420.31');
		const kept = await reload(sql, 'FAKE0000000000001');
		expect(kept.status).toBe('confirmed');
		expect(kept.lines.map((line) => [line.accountCode, line.amountCents])).toEqual([
			['400', 4500],
			['420', 4500]
		]);
		expect(
			(await reload(sql, edited.transactionId ?? '')).lines.map((line) => line.accountCode)
		).toEqual(['420']);
	});

	it('leaves every payment as it was after a price is changed and changed back', async () => {
		const snapshot = async () => ({
			prices: sql.all(
				'SELECT plan_id, price_cents, value_cents, value_account, contribution_account FROM plan_prices ORDER BY plan_id'
			),
			payments: [
				...(await listPayments(sql, 2026, 10)),
				...(await listPayments(sql, 2026, 11))
			].map((entry) => [
				entry.id,
				entry.status,
				entry.suggestionCode,
				entry.suggestionReason,
				entry.lines
			])
		});
		const before = await snapshot();
		const choices = await loadChoices(sql);
		// $39.00 is the price of two plans with the same parts.
		const pdf = choices.plans.find((plan) => plan.name === 'Basic Subscription - PDF');
		await savePlanPrice(sql, pdf?.id ?? 0, '2026-01-01', { part: 'price', input: '41' });
		await savePlanPrice(sql, pdf?.id ?? 0, '2026-01-01', { part: 'price', input: '39' });
		expect(await snapshot()).toEqual(before);
	});

	it('I1: splits a monthly payment once its plan has a value', async () => {
		const choices = await loadChoices(sql);
		const monthlyId = choices.plans.find((plan) => plan.name === 'Monthly donation ($15)')?.id ?? 0;
		const payment = october.find(
			(entry) => entry.grossCents === 1500 && entry.suggestedPlanId === monthlyId
		);
		if (!payment) throw new Error('The fixture has no $15.00 monthly payment in October.');
		await savePlanLetterDescription(sql, monthlyId, '2026-01-01', 'a year of Western Friend');
		await savePlanPrice(sql, monthlyId, '2026-01-01', { part: 'value', input: '10' });
		const after = await reload(sql, payment.transactionId ?? '');
		expect(after.status).toBe('suggested');
		expect(after.lines.map((line) => [line.accountCode, line.amountCents])).toEqual([
			['400', 1000],
			['420', 500]
		]);
		expect(await shownAnswer(after)).not.toBe(OTHER);
	});

	it('suggests again for a payment whose lines came from a linked plan', async () => {
		// The app writes "plan" lines for a renewal of a linked subscription.
		const before = find(october, 'FAKE0000000000001');
		sql.run(`UPDATE allocations SET source = 'plan' WHERE payment_id = ${before.id}`);
		await savePlanPrice(sql, before.suggestedPlanId ?? 0, '2026-01-01', {
			part: 'price',
			input: '96'
		});
		expect(await reload(sql, 'FAKE0000000000001')).toMatchObject({
			status: 'needs_decision',
			lines: []
		});
	});
});
