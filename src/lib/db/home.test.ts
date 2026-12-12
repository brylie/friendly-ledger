// Runs the Home queries against a real SQLite database holding the imported fixture.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { listPayments, monthOfPayment } from './categorize-read.ts';
import { answerPossibleMatch, confirmPayments } from './categorize.ts';
import { loadHome } from './home.ts';
import { prepareImport, saveImport } from './import.ts';
import { createTestSql, type TestSql } from './test-sql.ts';

const FIXTURE = path.resolve(import.meta.dirname, '../../../tests/fixtures/paypal-statement.csv');

let sql: TestSql;

beforeEach(() => {
	sql = createTestSql();
});

async function importFixture(): Promise<void> {
	const prepared = await prepareImport(sql, readFileSync(FIXTURE, 'utf8'));
	if (!prepared.ok) throw new Error('The fixture was not read.');
	await saveImport(sql, 'paypal-statement.csv', prepared.plan);
}

function count(where: string): number {
	return sql.all<{ n: number }>(`SELECT COUNT(*) AS n FROM payments WHERE ${where}`)[0]?.n ?? 0;
}

describe('loadHome', () => {
	it('shows this year with twelve empty months before the first import', async () => {
		const home = await loadHome(sql, '2027-01-05');
		expect(home.year).toBe(2027);
		expect(home.months).toHaveLength(12);
		expect(home.months.every((month) => month.paypalPayments === 0 && !month.closed)).toBe(true);
		expect(home.attention).toEqual({
			unlinkedSubscriptions: 0,
			possibleMatches: 0,
			matchPaymentId: null,
			batchesOff: 0
		});
	});

	it('counts the payments of each month of the year being worked on', async () => {
		await importFixture();
		const home = await loadHome(sql, '2027-01-05');
		expect(home.year).toBe(2026);
		const filled = home.months.filter((month) => month.paypalPayments > 0);
		expect(filled.map((month) => month.month)).toEqual([10, 11, 12]);
		for (const month of filled) {
			const inMonth = `tax_year = 2026 AND CAST(substr(date_local, 6, 2) AS INTEGER) = ${month.month}`;
			expect(month.paypalPayments).toBe(count(inMonth));
			expect(month.toCategorize).toBe(
				count(`${inMonth} AND status IN ('suggested', 'needs_decision')`)
			);
		}
	});

	it('counts possible duplicate donors, and no subscription whose payment is not confirmed', async () => {
		await importFixture();
		const { attention } = await loadHome(sql, '2026-12-03');
		expect(attention.unlinkedSubscriptions).toBe(0);
		expect(attention.possibleMatches).toBe(
			sql.all<{ n: number }>(
				'SELECT COUNT(*) AS n FROM donors WHERE possible_match_donor_id IS NOT NULL'
			)[0]?.n
		);
	});

	it('opens the earliest payment of a donor with a possible match that is not answered (#58)', async () => {
		await importFixture();
		const [first] = sql.all<{ id: number; donor_id: number }>(
			`SELECT payments.id, payments.donor_id FROM payments
			 JOIN donors ON donors.id = payments.donor_id
			 WHERE donors.possible_match_donor_id IS NOT NULL
			 ORDER BY payments.date_local, payments.time_local, payments.id LIMIT 1`
		);
		if (!first) throw new Error('The fixture has no possible match.');
		const { attention } = await loadHome(sql, '2026-12-03');
		expect(attention.matchPaymentId).toBe(first.id);
		// Categorize opens it in its month, with the match question on its card.
		const month = await monthOfPayment(sql, first.id);
		if (!month) throw new Error('The payment has no month.');
		const payment = (await listPayments(sql, month.year, month.month)).find(
			(entry) => entry.id === first.id
		);
		expect(payment?.donor?.possibleMatch).not.toBeNull();

		// Once answered, the count goes down and nothing is left to open.
		await answerPossibleMatch(sql, first.donor_id, false);
		const after = await loadHome(sql, '2026-12-03');
		expect(after.attention.possibleMatches).toBe(attention.possibleMatches - 1);
		expect(after.attention.matchPaymentId).not.toBe(first.id);
	});

	it('counts a subscription that stays unlinked after its payment is confirmed', async () => {
		await importFixture();
		const october = await listPayments(sql, 2026, 10);
		const payment = october.find(
			(entry) => entry.subscriptionId !== null && entry.status === 'suggested'
		);
		if (!payment) throw new Error('The fixture has no suggested subscription payment in October.');
		// Confirmed with no plan chosen, as for a price that two plans share.
		await confirmPayments(sql, [{ paymentId: payment.id, lines: payment.lines, linkPlanId: null }]);
		const home = await loadHome(sql, '2026-12-03');
		expect(home.attention.unlinkedSubscriptions).toBe(1);
		expect(home.months[9]).toMatchObject({ month: 10, done: 1 });
	});

	it('shows a closed month as closed', async () => {
		await importFixture();
		sql.run("UPDATE months SET status = 'closed' WHERE year = 2026 AND month = 10");
		const home = await loadHome(sql, '2026-12-03');
		expect(home.months[9]).toMatchObject({ month: 10, closed: true });
	});

	it('counts a saved deposit batch that does not match the bank statement', async () => {
		sql.run(
			"INSERT INTO check_batches (id, deposit_date, expected_total_cents, status) VALUES (1, '2026-11-21', 12500, 'saved')"
		);
		sql.run(
			`INSERT INTO payments (source, date_local, time_zone, tax_year, gross_cents, status, check_batch_id)
			 VALUES ('check', '2026-11-12', 'America/Los_Angeles', 2026, 7500, 'confirmed', 1)`
		);
		const home = await loadHome(sql, '2026-12-03');
		expect(home.attention.batchesOff).toBe(1);
		expect(home.months[10]).toMatchObject({ month: 11, checkBatches: 1 });
		sql.run('UPDATE check_batches SET expected_total_cents = 7500');
		expect((await loadHome(sql, '2026-12-03')).attention.batchesOff).toBe(0);
	});
});
