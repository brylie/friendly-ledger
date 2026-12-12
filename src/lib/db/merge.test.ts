// Merging two donors and undoing it (docs/screens/donors.md, "Merge two donors", D84), against a
// real SQLite database with the real migrations. All names, emails and amounts are fake.

import { beforeEach, describe, expect, it } from 'vitest';
import { loadDonorList } from './donors.ts';
import { answerPossibleMatch } from './categorize.ts';
import { prepareImport, undoImport } from './import.ts';
import { loadLetters } from './letters.ts';
import { mergeDonors, undoMerge } from './merge.ts';
import { createTestSql, type TestSql } from './test-sql.ts';

let sql: TestSql;

// Earlier than any test run, so a restore that forgets updated_at shows up in the snapshot.
const OLD = '2026-01-02 03:04:05';

beforeEach(() => {
	sql = createTestSql();
});

function lastId(): number {
	return sql.all<{ id: number }>('SELECT last_insert_rowid() AS id')[0]?.id ?? 0;
}

function donor(
	name: string,
	options: {
		emails?: string[];
		street?: string;
		greeting?: string;
		matchOf?: number;
		mergedInto?: number;
	} = {}
): number {
	sql.run(
		`INSERT INTO donors (display_name, greeting, address_line1, city, possible_match_donor_id,
		   merged_into_id, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		[
			name,
			options.greeting ?? null,
			options.street ?? null,
			options.street === undefined ? null : 'Springfield',
			options.matchOf ?? null,
			options.mergedInto ?? null,
			OLD,
			OLD
		]
	);
	const id = lastId();
	for (const email of options.emails ?? []) {
		sql.run(
			'INSERT INTO donor_emails (donor_id, email, created_at, updated_at) VALUES (?, ?, ?, ?)',
			[id, email, OLD, OLD]
		);
	}
	return id;
}

function pay(donorId: number, cents: number, options: { refundOf?: number } = {}): number {
	sql.run(
		`INSERT INTO payments (source, date_local, time_zone, tax_year, gross_cents, donor_id, status,
		   refund_of_payment_id, created_at, updated_at)
		 VALUES ('paypal', '2026-03-04', 'America/Los_Angeles', 2026, ?, ?, 'confirmed', ?, ?, ?)`,
		[cents, donorId, options.refundOf ?? null, OLD, OLD]
	);
	const id = lastId();
	sql.run(
		`INSERT INTO allocations (payment_id, account_code, amount_cents, source, created_at, updated_at)
		 VALUES (?, '420', ?, 'user', ?, ?)`,
		[id, cents, OLD, OLD]
	);
	return id;
}

function subscribe(donorId: number, subscriptionId: string): void {
	const [plan] = sql.all<{ id: number }>('SELECT id FROM plans ORDER BY id LIMIT 1');
	sql.run(
		`INSERT INTO subscriptions (subscription_id, plan_id, donor_id, linked_at, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		[subscriptionId, plan?.id ?? 0, donorId, OLD, OLD, OLD]
	);
}

function sendLetter(donorId: number): void {
	sql.run(
		`INSERT INTO letters (donor_id, tax_year, version, status, sent_at, method, snapshot)
		 VALUES (?, 2026, 1, 'sent', '2027-01-12', 'paper', '{"paymentIds":[]}')`,
		[donorId]
	);
}

/** Every row of every table, as text (the same check as the import undo test). */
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

/** Two donors for one person, and the rows around them that a merge has to handle. */
function setup() {
	const kept = donor('Robin Placeholder', {
		emails: ['robin@example.com'],
		greeting: 'Robin'
	});
	const other = donor('R. Placeholder', {
		emails: ['r.placeholder@example.org', 'robin.p@example.net'],
		street: '12 Example Street',
		matchOf: kept
	});
	const third = donor('Robin Placeholder', { emails: ['third@example.com'], matchOf: other });
	const earlier = donor('Robin P', { mergedInto: other });
	const payment = pay(other, 5000);
	pay(other, -1000, { refundOf: payment });
	pay(kept, 2500);
	pay(earlier, 700);
	subscribe(other, 'I-FAKESUB09001');
	return { kept, other, third, earlier };
}

describe('mergeDonors', () => {
	it('moves emails, payments and subscriptions to the kept donor, with the chosen address', async () => {
		const { kept, other, third, earlier } = setup();
		await mergeDonors(sql, kept, other, other);

		expect(
			sql.all('SELECT email FROM donor_emails WHERE donor_id = ? ORDER BY email', [kept])
		).toEqual([
			{ email: 'r.placeholder@example.org' },
			{ email: 'robin.p@example.net' },
			{ email: 'robin@example.com' }
		]);
		expect(sql.all('SELECT COUNT(*) AS n FROM payments WHERE donor_id = ?', [other])).toEqual([
			{ n: 0 }
		]);
		expect(sql.all('SELECT donor_id FROM subscriptions')).toEqual([{ donor_id: kept }]);
		expect(
			sql.all(
				'SELECT display_name, greeting, address_line1, city, possible_match_donor_id FROM donors WHERE id = ?',
				[kept]
			)
		).toEqual([
			{
				display_name: 'Robin Placeholder',
				greeting: 'Robin',
				address_line1: '12 Example Street',
				city: 'Springfield',
				possible_match_donor_id: null
			}
		]);
		expect(
			sql.all('SELECT merged_into_id FROM donors WHERE id IN (?, ?) ORDER BY id', [other, earlier])
		).toEqual([{ merged_into_id: kept }, { merged_into_id: kept }]);
		expect(sql.all('SELECT possible_match_donor_id FROM donors WHERE id = ?', [third])).toEqual([
			{ possible_match_donor_id: kept }
		]);
	});

	it('keeps the kept donor address when that one is chosen', async () => {
		const { kept, other } = setup();
		await mergeDonors(sql, other, kept, other);
		expect(sql.all('SELECT display_name, address_line1 FROM donors WHERE id = ?', [other])).toEqual(
			[{ display_name: 'R. Placeholder', address_line1: '12 Example Street' }]
		);
	});

	it('gives one letter total and one list row, and imports from either email match the kept donor', async () => {
		const { kept, other } = setup();
		await mergeDonors(sql, kept, other, kept);

		const letters = await loadLetters(sql, 2026);
		const robins = letters.letters.filter((row) => row.donorId === kept || row.donorId === other);
		// 50.00 - 10.00 + 25.00 + 7.00 from the donor merged earlier.
		expect(robins).toMatchObject([{ donorId: kept, totalCents: 7200 }]);
		expect((await loadDonorList(sql, 2026)).map((row) => row.id)).not.toContain(other);

		const header =
			'Date,Time,Time Zone,Description,Currency,Gross,Fee,Net,Balance,Transaction ID,From Email Address,Name,Bank Name,Bank Account,Shipping and Handling Amount,Sales Tax,Invoice ID,Reference Txn ID';
		const row =
			'10/05/2026,10:00:00,America/Los_Angeles,Donation Payment,USD,20.00,-0.88,19.12,"1,019.12",FAKE0000000009001,robin.p@example.net,R. Placeholder,,,0.00,0.00,,';
		const prepared = await prepareImport(sql, `${header}\n${row}\n`);
		if (!prepared.ok) throw new Error('The file was not read.');
		expect(prepared.plan.payments[0]?.donorRef).toBe(kept);
	});

	it('refuses when either donor has a sent letter, and changes nothing', async () => {
		const { kept, other } = setup();
		sendLetter(other);
		const before = snapshot();
		await expect(mergeDonors(sql, kept, other, kept)).rejects.toThrow('sent letter');
		await expect(mergeDonors(sql, other, kept, kept)).rejects.toThrow('sent letter');
		expect(snapshot()).toBe(before);
	});

	it('refuses the same donor twice and a donor that is already merged', async () => {
		const { kept, earlier } = setup();
		await expect(mergeDonors(sql, kept, kept, kept)).rejects.toThrow();
		await expect(mergeDonors(sql, kept, earlier, kept)).rejects.toThrow();
	});
});

describe('undoMerge', () => {
	it('restores both donors exactly: every table is the same as before', async () => {
		const { kept, other } = setup();
		const before = snapshot();
		const undo = await mergeDonors(sql, kept, other, other);
		expect(snapshot()).not.toBe(before);
		await undoMerge(sql, undo);
		expect(snapshot()).toBe(before);
	});

	it('restores exactly when the other donor kept its name', async () => {
		const { kept, other } = setup();
		const before = snapshot();
		await undoMerge(sql, await mergeDonors(sql, other, kept, kept));
		expect(snapshot()).toBe(before);
	});

	it('refuses an undo that no longer fits, and changes nothing', async () => {
		const { kept, other } = setup();
		const undo = await mergeDonors(sql, kept, other, kept);
		expect(await undoMerge(sql, undo)).toBe(true);
		const before = snapshot();
		expect(await undoMerge(sql, undo)).toBe(false);
		expect(snapshot()).toBe(before);
	});
});

describe('undoImport after a merge', () => {
	it('keeps a donor that another donor was merged into', async () => {
		const { kept, other } = setup();
		sql.run("INSERT INTO import_batches (kind, file_name) VALUES ('paypal_csv', 'fake.csv')");
		const batch = lastId();
		// The kept donor came from this import and has no payment of its own after it.
		sql.run('UPDATE donors SET import_batch_id = ? WHERE id = ?', [batch, kept]);
		sql.run('DELETE FROM payments WHERE donor_id = ?', [kept]);
		sql.run('DELETE FROM payments WHERE donor_id = ?', [other]);
		sql.run('DELETE FROM subscriptions');
		await mergeDonors(sql, kept, other, kept);
		await undoImport(sql, batch);
		expect(sql.all('SELECT id FROM donors WHERE id = ?', [kept])).toEqual([{ id: kept }]);
	});
});

describe('"Same person" on Categorize after a merge', () => {
	it('moves a donor merged into the removed donor to the existing one', async () => {
		const { kept, other, third } = setup();
		// Merging "third" away keeps "other", which "third" was a possible match of; then the
		// editor answers "Same person" for "other", which removes it.
		await mergeDonors(sql, other, third, other);
		sql.run('UPDATE donors SET possible_match_donor_id = ? WHERE id = ?', [kept, other]);
		await answerPossibleMatch(sql, other, true);
		expect(sql.all('SELECT merged_into_id FROM donors WHERE id = ?', [third])).toEqual([
			{ merged_into_id: kept }
		]);
	});
});
