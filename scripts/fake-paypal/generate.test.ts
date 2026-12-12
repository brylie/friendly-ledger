// The fake statement must read cleanly through the real importer, so manual tests start from
// a file the app accepts.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readPayPalCsv, type DescriptionRole, type RowOutcome } from '#lib/domain/paypal-csv.ts';
import { DESCRIPTIONS, UNKNOWN_DESCRIPTION, generateStatement } from './generate.ts';
import { makePayers } from './payers.ts';

// The seeded Description roles, read from the migration so the test follows the seed.
const SEED = readFileSync(
	new URL('../../src-tauri/migrations/0003_seed_western_friend.sql', import.meta.url),
	'utf8'
);
const ROLES: [string, DescriptionRole][] = [
	...SEED.matchAll(/\('([^']+)', '(income|refund|not_money_in)', [01]\)/g)
].map((match) => [match[1] ?? '', match[2] as DescriptionRole]);

function read(text: string): RowOutcome[] {
	const result = readPayPalCsv(text, ROLES);
	if (!result.ok) throw new Error(`Header rejected: ${result.missingColumns.join(', ')}`);
	return result.rows;
}

function payments(rows: RowOutcome[]) {
	return rows.flatMap((row) =>
		row.kind === 'payment' ? [{ ...row.payment, rowNumber: 0, role: row.role }] : []
	);
}

describe('generateStatement', () => {
	it('writes only Description values the seed knows, apart from the deliberate unknown one', () => {
		const known = new Set(ROLES.map(([description]) => description));
		for (const description of Object.values(DESCRIPTIONS)) {
			expect(known.has(description), description).toBe(true);
		}
		expect(known.has(UNKNOWN_DESCRIPTION)).toBe(false);
	});

	it('gives a normal month that imports with no unreadable or unknown rows', () => {
		const rows = read(generateStatement({ month: '2026-11', months: 3 }));
		expect(rows.length).toBeGreaterThan(50);
		expect(rows.filter((row) => row.kind === 'unreadable')).toEqual([]);
		expect(rows.filter((row) => row.kind === 'payment' && row.role === 'unknown')).toEqual([]);
		expect(rows.some((row) => row.kind === 'payment' && row.role === 'income')).toBe(true);
	});

	it('uses only fake emails and IDs', () => {
		const list = payments(read(generateStatement({ edgeCases: true, months: 2 })));
		const emails = list.map((payment) => payment.payerEmail ?? '');
		const transactionIds = list.flatMap((payment) => payment.transactionId ?? []);
		const subscriptionIds = list.flatMap((payment) => payment.subscriptionId ?? []);
		expect(
			emails.filter((email) => !/@(?:[a-z]+\.)?example\.(?:com|org|net)$/.test(email))
		).toEqual([]);
		expect(transactionIds.filter((id) => !/^FAKE\d{13}$/.test(id))).toEqual([]);
		expect(subscriptionIds.filter((id) => !/^I-FAKESUB\d{5}$/.test(id))).toEqual([]);
	});

	it('gives the same text for the same options', () => {
		expect(generateStatement({ seed: 7 })).toBe(generateStatement({ seed: 7 }));
	});

	it('keeps the same subscribers across months and never reuses a Transaction ID', () => {
		const october = payments(read(generateStatement({ month: '2026-10' })));
		const november = payments(read(generateStatement({ month: '2026-11' })));
		const subscriptions = (list: typeof october) =>
			new Set(list.map((payment) => payment.subscriptionId).filter(Boolean));
		const shared = [...subscriptions(october)].filter((id) => subscriptions(november).has(id));
		expect(shared.length).toBeGreaterThan(0);

		const ids = [...october, ...november].map((payment) => payment.transactionId);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('gives the same payments in the Excel form as in the PayPal form', () => {
		const options = { month: '2026-12', edgeCases: true };
		const paypal = payments(read(generateStatement({ ...options, form: 'paypal' })));
		const excel = payments(read(generateStatement({ ...options, form: 'excel' })));
		expect(excel).toEqual(paypal);
	});

	it('adds the edge rows only when asked', () => {
		const plain = read(generateStatement());
		const edge = read(generateStatement({ edgeCases: true }));
		const unknown = (rows: RowOutcome[]) =>
			rows.filter((row) => row.kind === 'payment' && row.role === 'unknown').length;
		expect(unknown(plain)).toBe(0);
		expect(unknown(edge)).toBe(1);
		expect(payments(edge).some((payment) => payment.currency === 'EUR')).toBe(true);
		expect(payments(edge).some((payment) => payment.transactionId === null)).toBe(true);
	});

	it('links both currency conversion rows to the EUR payment', () => {
		const rows = read(generateStatement({ edgeCases: true }));
		const euro = payments(rows).find((payment) => payment.currency === 'EUR');
		const conversions = rows.filter(
			(row) => row.kind === 'not_money_in' && row.description === DESCRIPTIONS.conversion
		);
		expect(euro?.transactionId).toMatch(/^FAKE\d{13}$/);
		expect(
			conversions.map((row) => row.kind === 'not_money_in' && row.parentTransactionId)
		).toEqual([euro?.transactionId, euro?.transactionId]);
	});

	it('always adds a chargeback, its hold and the release, even with only one payer who is an organization', () => {
		const seeds = Array.from({ length: 40 }, (_, index) => index + 1);
		// Make sure the seeds include a list whose only payer is an organization.
		expect(seeds.some((seed) => makePayers(seed, 1)[0]?.kind === 'organization')).toBe(true);
		for (const seed of seeds) {
			const text = generateStatement({ seed, payers: 1, edgeCases: true });
			for (const description of [
				DESCRIPTIONS.chargeback,
				DESCRIPTIONS.hold,
				DESCRIPTIONS.holdReversal
			]) {
				expect(text, `seed ${seed}`).toContain(`,${description},`);
			}
			expect(read(text).filter((row) => row.kind === 'unreadable')).toEqual([]);
		}
	});

	it('refuses a month in the wrong form', () => {
		expect(() => generateStatement({ month: '11/2026' })).toThrow('Month must look like');
	});
});
