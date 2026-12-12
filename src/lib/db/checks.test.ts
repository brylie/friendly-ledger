// Runs the deposit batch functions against a real SQLite database (docs/screens/checks.md).

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { repeatNotes, SPLIT, type CheckEntry } from '#lib/domain/checks.ts';
import { countTodo, listMonths, listPayments } from './categorize-read.ts';
import { confirmPayments } from './categorize.ts';
import {
	deleteBatch,
	listBatches,
	loadBatch,
	loadCheckChoices,
	loadSavedChecks,
	saveBatch
} from './checks.ts';
import { loadHome } from './home.ts';
import { prepareImport, saveImport } from './import.ts';
import { createTestSql, type TestSql } from './test-sql.ts';

const FIXTURE = path.resolve(import.meta.dirname, '../../../tests/fixtures/paypal-statement.csv');

let sql: TestSql;

beforeEach(() => {
	sql = createTestSql();
});

function entry(values: Partial<CheckEntry> = {}): CheckEntry {
	return {
		id: null,
		donorChoice: null,
		dateLocal: '2026-11-12',
		donorName: 'Pat Example',
		checkNumber: '902',
		amountCents: 7500,
		accountCode: '420',
		...values
	};
}

const november = { id: null, depositDate: '2026-11-21', expectedCents: 12_500 };

function count(table: string, where = '1 = 1'): number {
	return sql.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)[0]?.n ?? 0;
}

describe('saveBatch', () => {
	it('stores each check as a confirmed payment with one split line', async () => {
		const id = await saveBatch(sql, {
			...november,
			entries: [
				entry(),
				entry({
					donorName: 'Fake Friends Meeting',
					amountCents: 5000,
					accountCode: '420.2',
					checkNumber: null
				})
			]
		});
		expect(
			sql.all(
				`SELECT payments.source, payments.date_local, payments.tax_year, payments.gross_cents,
				        payments.fee_cents, payments.currency, payments.check_number, payments.status,
				        payments.time_zone, donors.display_name AS donor, months.year, months.month,
				        allocations.account_code, allocations.class, allocations.amount_cents,
				        allocations.source AS line_source
				 FROM payments JOIN donors ON donors.id = payments.donor_id
				 JOIN months ON months.id = payments.month_id
				 JOIN allocations ON allocations.payment_id = payments.id
				 WHERE payments.check_batch_id = ? ORDER BY payments.id`,
				[id]
			)
		).toEqual([
			{
				source: 'check',
				date_local: '2026-11-12',
				tax_year: 2026,
				gross_cents: 7500,
				fee_cents: 0,
				currency: 'USD',
				check_number: '902',
				status: 'confirmed',
				time_zone: 'America/Los_Angeles',
				donor: 'Pat Example',
				year: 2026,
				month: 11,
				account_code: '420',
				class: 'magazine',
				amount_cents: 7500,
				line_source: 'user'
			},
			{
				source: 'check',
				date_local: '2026-11-12',
				tax_year: 2026,
				gross_cents: 5000,
				fee_cents: 0,
				currency: 'USD',
				check_number: null,
				status: 'confirmed',
				time_zone: 'America/Los_Angeles',
				donor: 'Fake Friends Meeting',
				year: 2026,
				month: 11,
				account_code: '420.2',
				class: null,
				amount_cents: 5000,
				line_source: 'user'
			}
		]);
		expect(await listBatches(sql)).toEqual([
			{ id, depositDate: '2026-11-21', expectedCents: 12_500, totalCents: 12_500, checks: 2 }
		]);
	});

	it('takes the tax year from the check and the month from the deposit', async () => {
		await saveBatch(sql, {
			id: null,
			depositDate: '2027-01-05',
			expectedCents: 7500,
			entries: [entry({ dateLocal: '2026-12-28' })]
		});
		expect(
			sql.all(
				`SELECT payments.tax_year, months.year, months.month FROM payments
				 JOIN months ON months.id = payments.month_id`
			)
		).toEqual([{ tax_year: 2026, year: 2027, month: 1 }]);
	});

	it('uses a stored donor with the same name, in any capitals, and creates the others once', async () => {
		sql.run("INSERT INTO donors (id, display_name) VALUES (7, 'Pat Example')");
		await saveBatch(sql, {
			...november,
			entries: [
				entry({ donorName: 'pat example' }),
				entry({ donorName: 'New Person', amountCents: 2500 }),
				entry({ donorName: 'New Person', amountCents: 2500 })
			]
		});
		expect(count('donors')).toBe(2);
		expect(count('payments', 'donor_id = 7')).toBe(1);
		// A name with an accent matches too: SQLite alone would not fold its capitals.
		sql.run("INSERT INTO donors (id, display_name) VALUES (50, 'Émile Example')");
		await saveBatch(sql, {
			id: null,
			depositDate: '2026-11-28',
			expectedCents: 7500,
			entries: [entry({ donorName: 'émile example' })]
		});
		expect(count('payments', 'donor_id = 50')).toBe(1);
		expect(
			count('payments', "donor_id = (SELECT id FROM donors WHERE display_name = 'New Person')")
		).toBe(2);
	});

	it('saving again changes the checks in place and leaves no donor from a mistyped name', async () => {
		const id = await saveBatch(sql, {
			...november,
			entries: [entry({ donorName: 'Pet Example' }), entry({ donorName: 'Gone Person' })]
		});
		const [first] = (await loadBatch(sql, id))?.entries ?? [];
		if (!first) throw new Error('The batch has no check.');
		await saveBatch(sql, {
			id,
			depositDate: '2026-11-22',
			expectedCents: 7500,
			// The name is typed again, so the row no longer carries the earlier donor.
			entries: [{ ...first, donorName: 'Pat Example', donorChoice: null }]
		});
		expect(sql.all('SELECT display_name FROM donors')).toEqual([{ display_name: 'Pat Example' }]);
		expect(sql.all('SELECT id FROM payments')).toEqual([{ id: first.id }]);
		expect(count('allocations')).toBe(1);
		const donorId = sql.all<{ id: number }>('SELECT id FROM donors')[0]?.id ?? null;
		expect(await loadBatch(sql, id)).toEqual({
			id,
			depositDate: '2026-11-22',
			expectedCents: 7500,
			totalCents: 7500,
			checks: 1,
			entries: [entry({ id: first.id, donorChoice: donorId })]
		});
	});

	it('keeps a donor that has other payments or an email', async () => {
		await importFixture();
		const [donor] = sql.all<{ name: string }>(
			`SELECT display_name AS name FROM donors
			 WHERE id IN (SELECT donor_id FROM donor_emails) ORDER BY id LIMIT 1`
		);
		const donors = count('donors');
		const id = await saveBatch(sql, {
			...november,
			entries: [entry({ donorName: donor?.name ?? '' })]
		});
		expect(count('donors')).toBe(donors);
		await deleteBatch(sql, id);
		expect(count('donors')).toBe(donors);
	});

	it('saves nothing when a check has an account that does not exist', async () => {
		await expect(
			saveBatch(sql, { ...november, entries: [entry(), entry({ accountCode: '999' })] })
		).rejects.toThrow();
		expect(count('check_batches')).toBe(0);
		expect(count('payments')).toBe(0);
		expect(count('donors')).toBe(0);
	});

	it('needs a deposit date and a check', async () => {
		await expect(saveBatch(sql, { ...november, entries: [] })).rejects.toThrow(
			'Enter at least one check.'
		);
		await expect(
			saveBatch(sql, { ...november, depositDate: '', entries: [entry()] })
		).rejects.toThrow('Enter the deposit date.');
	});

	it('does not change a closed month', async () => {
		const id = await saveBatch(sql, { ...november, entries: [entry()] });
		sql.run("UPDATE months SET status = 'closed' WHERE year = 2026 AND month = 11");
		const message = 'November 2026 is closed. Reopen it to change this deposit.';
		await expect(saveBatch(sql, { ...november, entries: [entry()] })).rejects.toThrow(message);
		// Moving a batch out of a closed month is a change to that month too.
		await expect(
			saveBatch(sql, { id, depositDate: '2026-12-02', expectedCents: 7500, entries: [entry()] })
		).rejects.toThrow(message);
		await expect(deleteBatch(sql, id)).rejects.toThrow(message);
		expect(count('payments')).toBe(1);
	});
});

async function importFixture(): Promise<void> {
	const prepared = await prepareImport(sql, readFileSync(FIXTURE, 'utf8'));
	if (!prepared.ok) throw new Error('The fixture was not read.');
	await saveImport(sql, 'paypal-statement.csv', prepared.plan);
}

describe('checks beside PayPal payments', () => {
	it('are listed on the Categorize screen, and only a split check is counted as to do', async () => {
		await importFixture();
		const [todo, payments] = await Promise.all([countTodo(sql), listPayments(sql, 2026, 11)]);
		await saveBatch(sql, {
			...november,
			entries: [entry(), entry({ amountCents: 9000, accountCode: SPLIT })]
		});
		expect(await countTodo(sql)).toBe(todo + 1);
		const listed = await listPayments(sql, 2026, 11);
		expect(listed).toHaveLength(payments.length + 2);
		expect(listed.filter((payment) => payment.source === 'check')).toMatchObject([
			{ description: 'Check', checkNumber: '902', status: 'confirmed', transactionId: null },
			{ status: 'needs_decision', suggestionCode: 'check_split', lines: [] }
		]);
		const month = (await listMonths(sql)).find((entry) => entry.month === 11);
		expect(month?.total).toBe(payments.length + 2);
	});

	it('show on Home as a deposit batch, and as off when the total differs', async () => {
		await saveBatch(sql, { ...november, entries: [entry()] });
		const home = await loadHome(sql, '2026-12-03');
		expect(home.months[10]).toMatchObject({ month: 11, checkBatches: 1, paypalPayments: 0 });
		expect(home.attention.batchesOff).toBe(1);
	});

	it('D2a: a deposit without a bank statement amount is saved, listed and not counted as off', async () => {
		const id = await saveBatch(sql, { ...november, expectedCents: null, entries: [entry()] });
		expect(await listBatches(sql)).toEqual([
			{ id, depositDate: '2026-11-21', expectedCents: null, totalCents: 7500, checks: 1 }
		]);
		expect((await loadBatch(sql, id))?.expectedCents).toBeNull();
		expect((await loadHome(sql, '2026-12-03')).attention.batchesOff).toBe(0);
		// Typed later, the amount is compared as usual.
		await saveBatch(sql, { ...november, id, expectedCents: 9900, entries: [entry({ id: null })] });
		expect((await loadHome(sql, '2026-12-03')).attention.batchesOff).toBe(1);
	});

	it('count in the contribution total of the donor, next to a PayPal payment', async () => {
		await importFixture();
		const before = await listPayments(sql, 2026, 10);
		const payment = before.find((entry) => entry.donor !== null);
		if (!payment?.donor) throw new Error('The fixture has no payment with a donor.');
		await saveBatch(sql, {
			...november,
			entries: [entry({ donorName: payment.donor.displayName, dateLocal: '2026-11-12' })]
		});
		const after = (await listPayments(sql, 2026, 10)).find((entry) => entry.id === payment.id);
		expect(after?.otherContributionCents).toBe(payment.otherContributionCents + 7500);
	});
});

describe('a check that needs a split (examples D4)', () => {
	const patron = entry({ amountCents: 9000, accountCode: SPLIT, checkNumber: '311' });

	async function saveAndCategorize(): Promise<{ batchId: number; paymentId: number }> {
		const batchId = await saveBatch(sql, { ...november, expectedCents: 9000, entries: [patron] });
		const [check] = await listPayments(sql, 2026, 11);
		if (!check) throw new Error('The check is not listed.');
		expect(check).toMatchObject({
			status: 'needs_decision',
			suggestionReason: 'This check needs a split. Enter the accounts and amounts.',
			lines: []
		});
		await confirmPayments(sql, [
			{
				paymentId: check.id,
				linkPlanId: null,
				lines: [
					{ accountCode: '400', classCode: 'magazine', amountCents: 4500, source: 'user' },
					{ accountCode: '420', classCode: 'magazine', amountCents: 4500, source: 'user' }
				]
			}
		]);
		return { batchId, paymentId: check.id };
	}

	it('waits in Categorize and is confirmed there with two lines', async () => {
		const { batchId } = await saveAndCategorize();
		const [check] = await listPayments(sql, 2026, 11);
		expect(check).toMatchObject({ status: 'confirmed' });
		expect(check?.lines.map((line) => [line.accountCode, line.amountCents])).toEqual([
			['400', 4500],
			['420', 4500]
		]);
		expect((await loadBatch(sql, batchId))?.entries[0]?.accountCode).toBe(SPLIT);
		expect((await loadHome(sql, '2026-12-03')).months[10]).toMatchObject({ toCategorize: 0 });
	});

	it('keeps its lines when the batch is saved again with the same amount', async () => {
		const { batchId, paymentId } = await saveAndCategorize();
		const batch = await loadBatch(sql, batchId);
		await saveBatch(sql, {
			...november,
			id: batchId,
			expectedCents: 9000,
			entries: batch?.entries ?? []
		});
		expect(count('allocations', `payment_id = ${paymentId}`)).toBe(2);
		expect(count('payments', "status = 'confirmed'")).toBe(1);
	});

	it('needs a decision again when its amount changes', async () => {
		const { batchId, paymentId } = await saveAndCategorize();
		const [stored] = (await loadBatch(sql, batchId))?.entries ?? [];
		if (!stored) throw new Error('The batch has no check.');
		await saveBatch(sql, {
			...november,
			id: batchId,
			entries: [{ ...stored, amountCents: 11_400 }]
		});
		expect(count('allocations', `payment_id = ${paymentId}`)).toBe(0);
		expect(count('payments', "status = 'needs_decision'")).toBe(1);
	});

	it('becomes one confirmed line when the editor chooses an account after all', async () => {
		const { batchId, paymentId } = await saveAndCategorize();
		const [stored] = (await loadBatch(sql, batchId))?.entries ?? [];
		if (!stored) throw new Error('The batch has no check.');
		await saveBatch(sql, {
			...november,
			id: batchId,
			entries: [{ ...stored, accountCode: '400' }]
		});
		expect(
			sql.all('SELECT account_code, amount_cents FROM allocations WHERE payment_id = ?', [
				paymentId
			])
		).toEqual([{ account_code: '400', amount_cents: 9000 }]);
	});
});

describe('two donors with the same name (examples D5)', () => {
	beforeEach(() => {
		sql.run("INSERT INTO donors (id, display_name) VALUES (7, 'Pat Example')");
		sql.run("INSERT INTO donors (id, display_name) VALUES (8, 'Pat Example')");
		sql.run("INSERT INTO donor_emails (donor_id, email) VALUES (8, 'pat@example.com')");
	});

	it('never picks one: the save stops and nothing is stored', async () => {
		await expect(saveBatch(sql, { ...november, entries: [entry()] })).rejects.toThrow(
			'More than one donor is named Pat Example. Choose which one this is.'
		);
		expect(count('check_batches') + count('payments')).toBe(0);
	});

	it('uses the donor the editor chose', async () => {
		await saveBatch(sql, { ...november, entries: [entry({ donorChoice: 8 })] });
		expect(sql.all('SELECT donor_id FROM payments')).toEqual([{ donor_id: 8 }]);
		expect(count('donors')).toBe(2);
	});

	it('creates a third donor for "New donor"', async () => {
		await saveBatch(sql, { ...november, entries: [entry({ donorChoice: 'new' })] });
		expect(count('donors')).toBe(3);
		expect(sql.all('SELECT donor_id FROM payments')).toEqual([{ donor_id: 9 }]);
	});

	it('shows a hint for each, so she can tell them apart', async () => {
		await saveBatch(sql, { ...november, entries: [entry({ donorChoice: 7 })] });
		expect((await loadCheckChoices(sql)).donors).toEqual([
			{ id: 7, name: 'Pat Example', hint: 'last paid Nov 12, 2026' },
			{
				id: 8,
				name: 'Pat Example',
				hint: 'pat@example.com · no payments yet'
			}
		]);
	});
});

describe('deleteBatch and loadCheckChoices', () => {
	it('removes the batch, its checks and the donors only it used', async () => {
		const id = await saveBatch(sql, { ...november, entries: [entry()] });
		await deleteBatch(sql, id);
		expect(
			count('check_batches') + count('payments') + count('allocations') + count('donors')
		).toBe(0);
	});

	it('offers the income accounts', async () => {
		const choices = await loadCheckChoices(sql);
		expect(choices.accounts.map((account) => account.code)).toContain('420.2');
		expect(choices.accounts.map((account) => account.code)).not.toContain('620.9');
		// D6: the everyday choices in plain words, with the accounts set in Settings.
		expect(choices.uses.map((use) => [use.label, use.code])).toEqual([
			['A contribution', '420'],
			['A contribution from a meeting or organization', '420.2'],
			['A subscription', '400'],
			['A book purchase', '465']
		]);
		expect(choices.donors).toEqual([]);
	});
});

describe('a check that is already saved (examples D7)', () => {
	const march = { id: null, depositDate: '2026-03-03', expectedCents: 5000 };

	it('reads the saved checks with a number, by donor, with the deposit date', async () => {
		sql.run("INSERT INTO donors (id, display_name) VALUES (7, 'Alex Sample')");
		const batchId = await saveBatch(sql, {
			...march,
			entries: [
				entry({ donorName: 'Alex Sample', checkNumber: ' 1042 ', amountCents: 5000 }),
				entry({ donorName: 'Alex Sample', checkNumber: null, amountCents: 1000 })
			]
		});
		const saved = await loadSavedChecks(sql);
		expect(saved).toEqual([
			{
				batchId,
				depositDate: '2026-03-03',
				donorId: 7,
				checkNumber: '1042'
			}
		]);
		const row = { number: '1042', donor: 'Alex Sample', donorId: 7 };
		expect(repeatNotes([row], saved, null)).toEqual([
			'Check no. 1042 from Alex Sample is already saved, in the deposit of Mar 3, 2026. If it is the same check, remove this row.'
		]);
		expect(repeatNotes([row], saved, batchId)).toEqual([null]);
	});

	it('D7: saving anyway stores both checks', async () => {
		const check = entry({ donorName: 'Alex Sample', checkNumber: '1042', amountCents: 5000 });
		await saveBatch(sql, { ...march, entries: [check] });
		await saveBatch(sql, { ...march, depositDate: '2026-04-07', entries: [check] });
		expect(count('payments', "check_number = '1042'")).toBe(2);
	});
});
