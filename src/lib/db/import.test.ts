// Runs the import against a real SQLite database with the real migrations and the fake
// fixture file. Expected values come from docs/examples.md section A.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ImportPlan } from '#lib/domain/import-plan.ts';
import { listImports, prepareImport, saveImport, undoImport } from './import.ts';
import { createTestSql, type TestSql } from './test-sql.ts';

const FIXTURES = path.resolve(import.meta.dirname, '../../../tests/fixtures');
const statement = readFileSync(path.join(FIXTURES, 'paypal-statement.csv'), 'utf8');
const excelStatement = readFileSync(path.join(FIXTURES, 'paypal-statement-excel.csv'), 'utf8');

let sql: TestSql;

beforeEach(() => {
	sql = createTestSql();
});

async function plan(text: string): Promise<ImportPlan> {
	const prepared = await prepareImport(sql, text);
	if (!prepared.ok) throw new Error('The file was not read.');
	return prepared.plan;
}

function count(table: string, where = '1 = 1'): number {
	return sql.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)[0]?.n ?? 0;
}

describe('prepareImport', () => {
	it('saves nothing', async () => {
		await plan(statement);
		expect(count('payments')).toBe(0);
		expect(count('donors')).toBe(0);
		expect(count('import_batches')).toBe(0);
	});

	it('A6 and A6a: stops on a missing column, and says when the file is something else', async () => {
		expect(await prepareImport(sql, statement.replace('Transaction ID,', 'Txn,'))).toEqual({
			ok: false,
			missingColumns: ['Transaction ID'],
			looksLikeStatement: true
		});
		expect(await prepareImport(sql, 'Posting Date,Details,Debit\n1,2,3\n')).toMatchObject({
			ok: false,
			looksLikeStatement: false
		});
	});

	it('uses the seeded price list: a $90.00 subscription payment is the Patron split', async () => {
		const first = (await plan(statement)).payments[0];
		expect(first?.suggestion).toMatchObject({
			status: 'suggested',
			code: 'price_match',
			reason:
				'$90.00 is the Patron print subscription price, which splits 50% subscription and 50% contribution.'
		});
	});
});

describe('refund of an earlier year (examples C4)', () => {
	const lines = statement.split('\n');
	const header = lines[0] ?? '';
	// Row 4 is a $100.00 payment, and row 15 is its refund.
	const originalFile = `${header}\n${lines[4] ?? ''}\n`;
	const refundFile = `${header}\n${lines[15] ?? ''}\n`;

	it('needs a decision once the letter of the original’s year was sent', async () => {
		await saveImport(sql, 'original.csv', await plan(originalFile));
		// Pretend the payment was made last year, and that year's letter went out.
		sql.run("UPDATE payments SET tax_year = 2025, date_local = '2025-12-12', status = 'confirmed'");
		expect((await plan(refundFile)).payments[0]?.suggestion.code).not.toBe('refund_letter_sent');

		sql.run(
			`INSERT INTO letters (donor_id, tax_year, version, status)
			 SELECT donor_id, 2025, 1, 'sent' FROM payments`
		);
		const refund = await plan(refundFile);
		expect(refund.payments).toHaveLength(1);
		expect(refund.payments[0]?.suggestion).toMatchObject({
			status: 'needs_decision',
			code: 'refund_letter_sent',
			reason: 'Refund of a 2025 payment. The 2025 letter was already sent.',
			lines: []
		});
	});
});

describe('saveImport', () => {
	it('saves the payments, donors, months and suggested lines in one step', async () => {
		const prepared = await plan(statement);
		const batchId = await saveImport(sql, 'paypal-statement.csv', prepared);

		expect(count('payments')).toBe(36);
		expect(count('payments', `import_batch_id = ${batchId}`)).toBe(36);
		expect(count('donors')).toBe(prepared.newDonors.length);
		expect(count('payments', 'month_id IS NULL')).toBe(0);
		expect(count('months')).toBe(3);
		expect(count('payments', "status = 'suggested'")).toBe(
			prepared.payments.filter((planned) => planned.suggestion.status === 'suggested').length
		);
		// Every suggested payment has lines that add up to its gross amount.
		// No payment that needs a decision has lines.
		expect(
			sql.all(
				`SELECT payments.id FROM payments
				 LEFT JOIN allocations ON allocations.payment_id = payments.id
				 GROUP BY payments.id
				 HAVING (payments.status = 'suggested'
				         AND COALESCE(SUM(allocations.amount_cents), 0) <> payments.gross_cents)
				     OR (payments.status <> 'suggested' AND COUNT(allocations.id) > 0)`
			)
		).toEqual([]);
	});

	it('A14: stores a payment out with no donor and no lines, and creates no donor', async () => {
		await saveImport(sql, 'paypal-statement.csv', await plan(statement));
		expect(
			sql.all(
				`SELECT gross_cents, donor_id, is_payment_out, status, suggestion_code
				 FROM payments WHERE external_id = 'FAKE0000000000042'`
			)
		).toEqual([
			{
				gross_cents: -4900,
				donor_id: null,
				is_payment_out: 1,
				status: 'needs_decision',
				suggestion_code: 'payment_out'
			}
		]);
		expect(count('payments', 'is_payment_out = 1')).toBe(2);
		expect(count('donors', "display_name = 'Sample Web Hosting'")).toBe(0);
	});

	it('stores what the Categorize screen needs for a payment', async () => {
		await saveImport(sql, 'paypal-statement.csv', await plan(statement));
		expect(
			sql.all(
				`SELECT date_local, time_local, tax_year, gross_cents, fee_cents, reference_txn_id,
				        status, suggestion_code, suggested_plan_id IS NOT NULL AS has_plan
				 FROM payments WHERE external_id = 'FAKE0000000000001'`
			)
		).toEqual([
			{
				date_local: '2026-10-01',
				time_local: '08:02:11',
				tax_year: 2026,
				gross_cents: 9000,
				fee_cents: -228,
				reference_txn_id: 'I-FAKESUB00001',
				status: 'suggested',
				suggestion_code: 'price_match',
				has_plan: 1
			}
		]);
		expect(
			sql.all(
				`SELECT currency, gross_cents, status, suggestion_code,
				        (SELECT COUNT(*) FROM allocations WHERE payment_id = payments.id) AS lines
				 FROM payments WHERE currency = 'EUR'`
			)
		).toEqual([
			// Stored in its own currency, with no lines (SPEC 4.1).
			{
				currency: 'EUR',
				gross_cents: 5000,
				status: 'needs_decision',
				suggestion_code: 'other_currency',
				lines: 0
			}
		]);
	});

	it('links each refund to the payment it takes back', async () => {
		await saveImport(sql, 'paypal-statement.csv', await plan(statement));
		expect(
			sql.all(
				`SELECT refund.gross_cents AS refund, original.gross_cents AS original
				 FROM payments AS refund JOIN payments AS original ON original.id = refund.refund_of_payment_id
				 ORDER BY refund.id`
			)
		).toEqual([
			{ refund: -10000, original: 10000 },
			{ refund: -3900, original: 3900 }
		]);
	});

	it('never stores the bank columns or the balance', async () => {
		await saveImport(sql, 'paypal-statement.csv', await plan(statement));
		const everything = JSON.stringify([
			sql.all('SELECT * FROM payments'),
			sql.all('SELECT * FROM donors'),
			sql.all('SELECT * FROM import_batches')
		]);
		expect(everything).not.toMatch(/Fake Community Bank/);
		expect(everything).not.toMatch(/12,387\.72|1238772/);
	});

	it('A5 and A7: the same file again adds nothing', async () => {
		await saveImport(sql, 'paypal-statement.csv', await plan(statement));
		const again = await plan(statement);
		expect(again.payments).toHaveLength(0);
		expect(again.duplicates).toHaveLength(36);
		expect(again.newDonors).toHaveLength(0);
	});

	it('A11: the file Excel saved again is the same payments, less the row with the changed ID', async () => {
		await saveImport(sql, 'paypal-statement.csv', await plan(statement));
		const again = await plan(excelStatement);
		expect(again.payments).toHaveLength(0);
		expect(again.duplicates).toHaveLength(35);
		expect(again.unreadable).toHaveLength(1);
	});

	it('A12a: holds back a closed month, and imports it after the month is reopened', async () => {
		sql.run("INSERT INTO months (year, month, status) VALUES (2026, 10, 'closed')");
		const first = await plan(statement);
		expect(first.closedMonths).toEqual([{ month: '2026-10', count: 12 }]);
		await saveImport(sql, 'paypal-statement.csv', first);
		expect(count('payments', "date_local LIKE '2026-10-%'")).toBe(0);

		sql.run("UPDATE months SET status = 'open' WHERE year = 2026 AND month = 10");
		const second = await plan(statement);
		expect(second.payments).toHaveLength(12);
		expect(second.duplicates).toHaveLength(24);
	});

	it('saves nothing when one statement fails', async () => {
		const prepared = await plan(statement);
		// Another payment takes the ID the import is about to use.
		const broken = {
			...prepared,
			payments: [...prepared.payments, ...prepared.payments.slice(0, 1)]
		};
		await expect(saveImport(sql, 'paypal-statement.csv', broken)).rejects.toThrow();
		expect(count('payments')).toBe(0);
		expect(count('donors')).toBe(0);
		expect(count('import_batches')).toBe(0);
	});

	it('matches a second import to the donors of the first by email', async () => {
		const first = await plan(statement);
		await saveImport(sql, 'october.csv', first);
		const donors = count('donors');
		await undoLatest();
		expect(count('donors')).toBe(0);
		await saveImport(sql, 'october.csv', await plan(statement));
		expect(count('donors')).toBe(donors);
	});
});

async function undoLatest(): Promise<void> {
	const [latest] = await listImports(sql);
	if (!latest) throw new Error('No import to undo.');
	await undoImport(sql, latest.id);
}

describe('listImports and undoImport', () => {
	it('lists an import with its counts', async () => {
		await saveImport(sql, 'paypal-statement.csv', await plan(statement));
		expect(await listImports(sql)).toMatchObject([
			{
				fileName: 'paypal-statement.csv',
				dateFrom: '2026-10-01',
				dateTo: '2026-12-31',
				newPayments: 36,
				duplicates: 0,
				paymentCount: 36,
				confirmedCount: 0,
				undoBlocked: null
			}
		]);
	});

	it('A13: undo removes the payments, the donors with no other payments, and the links', async () => {
		// An earlier import holds one payment from a donor who is also in the file.
		sql.run(
			"INSERT INTO import_batches (id, kind, file_name) VALUES (1, 'paypal_csv', 'earlier.csv')"
		);
		sql.run("INSERT INTO donors (id, display_name) VALUES (1, 'Margaret Example')");
		sql.run("INSERT INTO donor_emails (donor_id, email) VALUES (1, 'margaret@example.com')");
		sql.run(
			`INSERT INTO payments (source, external_id, date_local, time_zone, tax_year, gross_cents, donor_id, import_batch_id)
			 VALUES ('paypal', 'FAKE9999999999999', '2026-09-08', 'America/Los_Angeles', 2026, 9000, 1, 1)`
		);

		const batchId = await saveImport(sql, 'paypal-statement.csv', await plan(statement));
		// Confirming a payment of the batch created a subscription link.
		const [linked] = sql.all<{ id: number; donor_id: number }>(
			"SELECT id, donor_id FROM payments WHERE external_id = 'FAKE0000000000002'"
		);
		sql.run("UPDATE payments SET status = 'confirmed' WHERE id = ?", [linked?.id ?? 0]);
		sql.run(
			`INSERT INTO subscriptions (subscription_id, plan_id, donor_id, linked_by_payment_id)
			 VALUES ('I-FAKESUB00002', 1, ?, ?)`,
			[linked?.donor_id ?? 0, linked?.id ?? 0]
		);
		expect((await listImports(sql))[0]).toMatchObject({ id: batchId, confirmedCount: 1 });

		await undoImport(sql, batchId);
		expect(count('payments')).toBe(1);
		expect(count('subscriptions')).toBe(0);
		expect(sql.all('SELECT display_name FROM donors')).toEqual([
			{ display_name: 'Margaret Example' }
		]);
		expect(count('donor_emails')).toBe(1);
		expect(await listImports(sql)).toHaveLength(1);
	});

	it('A13: undo is not offered when a payment of the import is in a closed month', async () => {
		const batchId = await saveImport(sql, 'paypal-statement.csv', await plan(statement));
		sql.run("UPDATE months SET status = 'closed' WHERE year = 2026 AND month = 10");
		expect((await listImports(sql))[0]?.undoBlocked).toBe(
			'This import has payments in a closed month.'
		);
		await expect(undoImport(sql, batchId)).rejects.toThrow('closed month');
		expect(count('payments')).toBe(36);
	});

	it('undo is not offered when a payment of the import is in a sent letter (D76)', async () => {
		const batchId = await saveImport(sql, 'paypal-statement.csv', await plan(statement));
		const [payment] = sql.all<{ id: number; donor_id: number }>(
			'SELECT id, donor_id FROM payments WHERE donor_id IS NOT NULL ORDER BY id LIMIT 1'
		);
		sql.run(
			`INSERT INTO letters (donor_id, tax_year, version, status, sent_at, method, snapshot)
			 VALUES (?, 2026, 1, 'sent', '2027-01-12', 'paper', ?)`,
			[payment?.donor_id ?? 0, JSON.stringify({ paymentIds: [payment?.id] })]
		);
		expect((await listImports(sql))[0]?.undoBlocked).toBe(
			'This import has payments in a letter that was sent.'
		);
		await expect(undoImport(sql, batchId)).rejects.toThrow('letter that was sent');
		expect(count('payments')).toBe(36);
	});
});

describe('undo restores the earlier state (SPEC 5.6)', () => {
	/** Every row of every table, as text. */
	function snapshot(): string {
		const tables = sql
			.all<{ name: string }>(
				"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
			)
			.map((table) => table.name);
		return JSON.stringify(
			tables.map((name) => [name, sql.all(`SELECT * FROM ${name} ORDER BY 1, 2`)]),
			null,
			1
		);
	}

	it('leaves the database identical after import and undo', async () => {
		// An earlier import, so the second one meets stored donors, payments and a refund's original.
		const lines = statement.split('\n');
		const header = lines[0] ?? '';
		await saveImport(sql, 'first.csv', await plan(`${header}\n${lines.slice(1, 9).join('\n')}\n`));
		const before = snapshot();

		const batchId = await saveImport(sql, 'second.csv', await plan(statement));
		expect(snapshot()).not.toBe(before);
		await undoImport(sql, batchId);
		expect(snapshot()).toBe(before);
	});
});
