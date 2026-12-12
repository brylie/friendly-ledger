// Expected values come from docs/examples.md section A. The fixtures hold fake data only.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	fallbackKey,
	parseCsv,
	parsePayPalDate,
	parsePayPalTime,
	readPayPalCsv,
	type DescriptionRole,
	type PayPalCsvResult,
	type PayPalPayment,
	type RowOutcome
} from './paypal-csv.ts';

const FIXTURES = path.resolve(import.meta.dirname, '../../../tests/fixtures');

// The seeded roles from src-tauri/migrations/0003_seed_western_friend.sql that the fixtures use.
const ROLES: [string, DescriptionRole][] = [
	['Subscription Payment', 'income'],
	['Donation Payment', 'income'],
	['Website Payment', 'income'],
	['Mobile Payment', 'income'],
	['Express Checkout Payment', 'income'],
	['Payment Refund', 'refund'],
	['Chargeback', 'refund'],
	['General Withdrawal', 'not_money_in'],
	['User Initiated Withdrawal', 'not_money_in'],
	['General Currency Conversion', 'not_money_in'],
	['Hold on Balance for Dispute Investigation', 'not_money_in'],
	['Reversal of General Account Hold', 'not_money_in']
];

const HEADER =
	'Date,Time,Time Zone,Description,Currency,Gross,Fee,Net,Balance,Transaction ID,From Email Address,Name,Bank Name,Bank Account,Shipping and Handling Amount,Sales Tax,Invoice ID,Reference Txn ID';

function fixture(name: string): string {
	return readFileSync(path.join(FIXTURES, name), 'utf8');
}

function rowsOf(result: PayPalCsvResult): RowOutcome[] {
	if (!result.ok) throw new Error(`Missing columns: ${result.missingColumns.join(', ')}`);
	return result.rows;
}

function payments(rows: RowOutcome[]): PayPalPayment[] {
	return rows.flatMap((row) => (row.kind === 'payment' ? [row.payment] : []));
}

function read(dataRows: string[]): RowOutcome[] {
	return rowsOf(readPayPalCsv([HEADER, ...dataRows].join('\n'), ROLES));
}

function firstPayment(dataRow: string): PayPalPayment {
	const payment = payments(read([dataRow]))[0];
	if (!payment) throw new Error('The row was not read as a payment');
	return payment;
}

function row(overrides: Partial<Record<string, string>>): string {
	const values: Record<string, string> = {
		Date: '9/8/26',
		Time: '4:05:00',
		'Time Zone': 'America/Los_Angeles',
		Description: 'Subscription Payment',
		Currency: 'USD',
		Gross: '15',
		Fee: '-0.80',
		Net: '14.20',
		Balance: '"12,345.67"',
		'Transaction ID': 'FAKE0000000000001',
		'From Email Address': 'person@example.com',
		Name: 'Person Example',
		'Invoice ID': '00000000000000000000000000000001',
		'Reference Txn ID': 'I-TEST00000001',
		...overrides
	};
	return HEADER.split(',')
		.map((column) => values[column] ?? '')
		.join(',');
}

describe('parseCsv', () => {
	it('keeps commas and quotes that are inside quoted fields', () => {
		expect(parseCsv('a,"1,250.00","say ""hi"""\r\nb,,\n')).toEqual([
			['a', '1,250.00', 'say "hi"'],
			['b', '', '']
		]);
	});

	it('reads a last line with no line ending, and skips a byte order mark', () => {
		expect(parseCsv('﻿a,b\nc,d')).toEqual([
			['a', 'b'],
			['c', 'd']
		]);
	});
});

describe('amounts (examples A1)', () => {
	it.each([
		['15', 1500],
		['15.00', 1500],
		['"1,250.00"', 125000]
	])('reads a gross of %s as %i cents', (gross, cents) => {
		expect(firstPayment(row({ Gross: gross })).grossCents).toBe(cents);
	});

	it('reads the fee as negative cents', () => {
		expect(firstPayment(row({})).feeCents).toBe(-80);
	});

	it('never keeps the Balance, Bank Name or Bank Account columns', () => {
		const payment = firstPayment(row({ 'Bank Name': 'Fake Bank', 'Bank Account': '0000' }));
		expect(JSON.stringify(payment)).not.toMatch(/12,345|1234567|Fake Bank|0000"/);
	});
});

describe('dates and tax year (examples A2)', () => {
	it.each([
		{
			date: '9/8/26',
			time: '4:05:00',
			dateLocal: '2026-09-08',
			timeLocal: '04:05:00',
			taxYear: 2026
		},
		{
			date: '12/31/26',
			time: '23:30:00',
			dateLocal: '2026-12-31',
			timeLocal: '23:30:00',
			taxYear: 2026
		},
		{
			date: '1/1/27',
			time: '0:15:00',
			dateLocal: '2027-01-01',
			timeLocal: '00:15:00',
			taxYear: 2027
		}
	])('$date $time is $dateLocal, tax year $taxYear', ({ date, time, ...expected }) => {
		const payment = firstPayment(row({ Date: date, Time: time }));
		expect(payment).toMatchObject(expected);
		expect(payment.timeZone).toBe('America/Los_Angeles');
	});

	it('refuses dates and times that do not exist', () => {
		expect(() => parsePayPalDate('2/30/26')).toThrow('Not a date');
		expect(() => parsePayPalDate('13/1/26')).toThrow('Not a date');
		expect(() => parsePayPalDate('2026-09-08')).toThrow('Not a date');
		expect(() => parsePayPalTime('24:00:00')).toThrow('Not a time');
		expect(parsePayPalDate('2/29/2028')).toBe('2028-02-29');
	});

	it('reports a row it cannot read, and still reads the others', () => {
		const rows = read([row({ Date: 'yesterday' }), row({ Gross: '15.999' }), row({})]);
		expect(rows.map((outcome) => outcome.kind)).toEqual(['unreadable', 'unreadable', 'payment']);
		expect(rows[0]).toMatchObject({ rowNumber: 2, reason: 'Not a date: "yesterday"' });
	});
});

describe('rows', () => {
	it('skips rows of only commas (examples A3)', () => {
		const empty = Array.from({ length: 46 }, () => ','.repeat(17));
		expect(read([row({}), ...empty])).toHaveLength(1);
	});

	it('recognizes a subscription ID in Reference Txn ID (examples A4 and A10)', () => {
		expect(firstPayment(row({ 'Reference Txn ID': 'I-TEST00000001' }))).toMatchObject({
			subscriptionId: 'I-TEST00000001',
			parentTransactionId: null
		});
	});

	it('reads any other Reference Txn ID as the parent payment (examples A10)', () => {
		const refund = row({
			Description: 'Payment Refund',
			Gross: '-100.00',
			Fee: '1.99',
			'Reference Txn ID': 'FAKE0000000000004'
		});
		expect(read([refund])[0]).toMatchObject({
			kind: 'payment',
			role: 'refund',
			payment: {
				grossCents: -10000,
				feeCents: 199,
				subscriptionId: null,
				parentTransactionId: 'FAKE0000000000004'
			}
		});
	});

	it('stops when a required column is missing (examples A6)', () => {
		const text = fixture('paypal-statement.csv').replace('Transaction ID,', 'Txn,');
		expect(readPayPalCsv(text, ROLES)).toMatchObject({
			ok: false,
			missingColumns: ['Transaction ID'],
			looksLikeStatement: true
		});
	});

	it.each([
		// 6 of the 11 required columns: still offered the column mapping.
		['Date,Time,Time Zone,Description,Currency,Gross,Amount', true],
		// 5 of 11: fewer than half.
		['Date,Time,Time Zone,Description,Currency,Amount', false],
		['Posting Date,Details,Debit,Credit,Balance', false],
		['', false]
	])('says whether %j looks like a PayPal statement (examples A6a)', (header, expected) => {
		expect(readPayPalCsv(`${header}\n1,2,3\n`, ROLES)).toMatchObject({
			ok: false,
			looksLikeStatement: expected
		});
	});

	it('keeps a row with no Transaction ID, with a key for the second import (examples A7)', () => {
		const payment = firstPayment(
			row({ 'Transaction ID': '', 'From Email Address': 'Jamie@Example.com' })
		);
		expect(payment.transactionId).toBeNull();
		expect(fallbackKey(payment)).toBe('2026-09-08|04:05:00|1500|jamie@example.com');
	});

	it('reads an unknown type with the bank columns filled in as a transfer to the bank', () => {
		const transfer = row({
			Description: 'Some New Transfer',
			Gross: '-500.00',
			Fee: '0.00',
			'Bank Name': 'Fake Community Bank',
			'Bank Account': '0000'
		});
		expect(read([transfer])).toMatchObject([
			{ kind: 'not_money_in', rowNumber: 2, description: 'Some New Transfer' }
		]);
	});

	it('reads the statement as downloaded: MM/DD/YYYY dates and two decimals', () => {
		expect(firstPayment(row({ Date: '09/08/2026', Time: '04:05:00', Gross: '15.00' }))).toEqual(
			firstPayment(row({}))
		);
	});

	it('counts rows that are not money in, and does not turn them into payments (examples A8)', () => {
		const rows = read([
			row({ Description: 'General Withdrawal', Gross: '"-1,500.00"', Fee: '0.00' }),
			row({})
		]);
		expect(rows.map((outcome) => outcome.kind)).toEqual(['not_money_in', 'payment']);
	});

	it('finds a Description value whatever its capitals', () => {
		expect(read([row({ Description: 'subscription payment' })])[0]).toMatchObject({
			kind: 'payment',
			role: 'income'
		});
	});

	it('flags a Description value it does not know (examples A9)', () => {
		const rows = read([
			row({ Description: 'Mystery Credit', Gross: '30.00' }),
			row({ Description: 'Mystery Debit', Gross: '-10.00', Fee: '0.00' })
		]);
		expect(rows[0]).toMatchObject({ kind: 'payment', role: 'unknown' });
		expect(rows[1]).toMatchObject({
			kind: 'payment',
			role: 'payment_out',
			payment: { rowNumber: 3, description: 'Mystery Debit', grossCents: -1000 }
		});
	});

	it('reads any other negative row as a payment out (examples A14, D78)', () => {
		const rows = read([
			row({ Description: 'Express Checkout Payment', Gross: '-49.00', Fee: '0.00' }),
			row({ Description: 'Payment Refund', Gross: '-49.00', 'Reference Txn ID': 'FAKE1' }),
			row({ Description: 'General Withdrawal', Gross: '-49.00' }),
			row({ Description: 'Express Checkout Payment', Gross: '-49.00', 'Bank Name': 'Fake Bank' })
		]);
		expect(
			rows.map((outcome) => (outcome.kind === 'payment' ? outcome.role : outcome.kind))
		).toEqual(['payment_out', 'refund', 'not_money_in', 'not_money_in']);
	});
});

function count(rows: RowOutcome[]): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const outcome of rows) {
		const key = outcome.kind === 'payment' ? `payment:${outcome.role}` : outcome.kind;
		counts[key] = (counts[key] ?? 0) + 1;
	}
	return counts;
}

describe('fixture: paypal-statement.csv (as downloaded from PayPal)', () => {
	const rows = rowsOf(readPayPalCsv(fixture('paypal-statement.csv'), ROLES));

	it('sorts all 42 rows into the right group', () => {
		expect(rows).toHaveLength(42);
		expect(count(rows)).toEqual({
			'payment:income': 31,
			'payment:refund': 2,
			'payment:unknown': 1,
			'payment:payment_out': 2,
			not_money_in: 6
		});
	});

	it('has the cases the Categorize screen needs', () => {
		const all = payments(rows);
		expect(all.filter((payment) => payment.subscriptionId === 'I-FAKESUB00003')).toHaveLength(3);
		expect(all.filter((payment) => payment.transactionId === null)).toHaveLength(1);
		expect(all.filter((payment) => payment.currency !== 'USD')).toHaveLength(1);
		// Every payment is in 2026, so a seeded database opens Donors and letters on 2026 (#56).
		expect(new Set(all.map((payment) => payment.taxYear))).toEqual(new Set([2026]));
		expect(all.find((payment) => payment.timeLocal === '23:30:00')).toMatchObject({
			dateLocal: '2026-12-31',
			taxYear: 2026
		});
	});

	it('points the refund at a payment in the same file', () => {
		const all = payments(rows);
		const refund = all.find((payment) => payment.description === 'Payment Refund');
		const original = all.find((payment) => payment.transactionId === refund?.parentTransactionId);
		expect(original?.grossCents).toBe(10000);
		expect(refund?.grossCents).toBe(-10000);
	});

	it('keeps nothing from the bank columns of a transfer', () => {
		expect(JSON.stringify(rows)).not.toMatch(/Fake Community Bank/);
	});
});

describe('fixture: paypal-statement-excel.csv (saved again by Excel, examples A11)', () => {
	const original = rowsOf(readPayPalCsv(fixture('paypal-statement.csv'), ROLES));
	const rows = rowsOf(readPayPalCsv(fixture('paypal-statement-excel.csv'), ROLES));

	it('skips the 30 empty rows and stops the row whose ID Excel changed', () => {
		expect(rows).toHaveLength(42);
		expect(rows.filter((outcome) => outcome.kind === 'unreadable')).toEqual([
			{
				kind: 'unreadable',
				rowNumber: 30,
				reason: 'This ID looks changed by Excel. Import the original file from PayPal.'
			}
		]);
	});

	it('reads every other row exactly as in the original file', () => {
		const changed = (outcome: RowOutcome) =>
			(outcome.kind === 'payment' ? outcome.payment.rowNumber : outcome.rowNumber) === 30;
		expect(rows.filter((outcome) => !changed(outcome))).toEqual(
			original.filter((outcome) => !changed(outcome))
		);
	});
});
