// Test helper for the Categorize tests: a real SQLite database holding the imported fixture,
// and small ways to find a payment in it. Not used by the app.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { listPayments, type PaymentView } from './categorize-read.ts';
import { prepareImport, saveImport } from './import.ts';
import { createTestSql, type TestSql } from './test-sql.ts';

export const FIXTURE = path.resolve(
	import.meta.dirname,
	'../../../tests/fixtures/paypal-statement.csv'
);

/** A new database with the PayPal fixture imported. */
export async function importFixture(): Promise<TestSql> {
	const sql = createTestSql();
	const prepared = await prepareImport(sql, readFileSync(FIXTURE, 'utf8'));
	if (!prepared.ok) throw new Error('The fixture was not read.');
	await saveImport(sql, 'paypal-statement.csv', prepared.plan);
	return sql;
}

export function find(payments: readonly PaymentView[], transactionId: string): PaymentView {
	const payment = payments.find((entry) => entry.transactionId === transactionId);
	if (!payment) throw new Error(`No payment ${transactionId}`);
	return payment;
}

export async function novemberRefund(sql: TestSql): Promise<PaymentView> {
	const november = await listPayments(sql, 2026, 11);
	const found = november.find((payment) => payment.description === 'Payment Refund');
	if (!found) throw new Error('The fixture has no refund in November.');
	return found;
}

/** An October payment as it is in the database now. */
export async function reload(sql: TestSql, transactionId: string): Promise<PaymentView> {
	return find(await listPayments(sql, 2026, 10), transactionId);
}

export function count(sql: TestSql, table: string): number {
	return sql.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)[0]?.n ?? 0;
}
