// The Donor screen's state and actions against a real SQLite database
// (docs/screens/donor-detail.md). All names, emails and amounts are fake.

import { beforeEach, describe, expect, it } from 'vitest';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import { DonorScreen } from './donor.svelte.ts';

let sql: TestSql;
let screen: DonorScreen;
let alex: number;

beforeEach(() => {
	sql = createTestSql();
	sql.run('INSERT INTO donors (display_name, address_line1, city) VALUES (?, ?, ?)', [
		'Alex Sample',
		'1 Example Street',
		'Springfield'
	]);
	alex = sql.all<{ id: number }>('SELECT last_insert_rowid() AS id')[0]?.id ?? 0;
	sql.run('INSERT INTO donor_emails (donor_id, email) VALUES (?, ?)', [alex, 'alex@example.com']);
	sql.run(
		`INSERT INTO payments (source, date_local, time_zone, tax_year, gross_cents, donor_id, status)
		 VALUES ('check', '2026-03-04', 'America/Los_Angeles', 2026, 4500, ?, 'confirmed')`,
		[alex]
	);
	sql.run(
		`INSERT INTO allocations (payment_id, account_code, amount_cents, source)
		 VALUES (last_insert_rowid(), '420', 4500, 'user')`
	);
	screen = new DonorScreen(sql, () => '2027-01-20');
});

describe('DonorScreen', () => {
	it('loads the donor and a copy of the fields for the form', async () => {
		await screen.load(alex);
		expect(screen.failed).toBe(false);
		expect(screen.missing).toBe(false);
		expect(screen.view?.lettersYear).toBe(2026);
		expect(screen.view?.emails).toEqual(['alex@example.com']);
		expect(screen.fields?.name).toBe('Alex Sample');
		expect(screen.fields?.addressLine1).toBe('1 Example Street');
		expect(screen.hasSentLetter).toBe(false);
		expect(screen.storedThisYear).toBe(false);
	});

	it('says when the donor is not in the app', async () => {
		await screen.load(999);
		expect(screen.missing).toBe(true);
		expect(screen.view).toBeNull();
		expect(screen.fields).toBeNull();
	});

	it('says when the donor could not be loaded', async () => {
		sql.select = () => Promise.reject(new Error('disk busy'));
		await screen.load(alex);
		expect(screen.failed).toBe(true);
	});

	it('knows about a sent letter of the letters year', async () => {
		sql.run(
			`INSERT INTO letters (donor_id, tax_year, version, status, sent_at, method, snapshot)
			 VALUES (?, 2026, 1, 'sent', '2027-01-12', 'paper', '{"paymentIds":[]}')`,
			[alex]
		);
		await screen.load(alex);
		expect(screen.hasSentLetter).toBe(true);
		expect(screen.storedThisYear).toBe(true);
	});

	it('saves the fields and loads the donor again', async () => {
		await screen.load(alex);
		if (!screen.fields) throw new Error('The form did not load.');
		screen.fields.name = 'Alex Q. Sample';
		screen.fields.greeting = 'Alex';
		await screen.save();
		expect(screen.result).toEqual({ ok: true, text: 'Saved.' });
		expect(screen.nameMissing).toBe(false);
		expect(screen.saving).toBe(false);
		expect(screen.view?.fields.name).toBe('Alex Q. Sample');
		expect(screen.fields.greeting).toBe('Alex');
	});

	it('asks for a name and saves nothing without one', async () => {
		await screen.load(alex);
		if (!screen.fields) throw new Error('The form did not load.');
		screen.fields.name = '  ';
		await screen.save();
		expect(screen.result).toEqual({ ok: false, text: 'Type a name. Nothing was saved.' });
		expect(screen.nameMissing).toBe(true);
		expect(screen.saving).toBe(false);
		expect(sql.all('SELECT display_name FROM donors')).toEqual([{ display_name: 'Alex Sample' }]);
	});

	it('says when the changes could not be saved', async () => {
		await screen.load(alex);
		sql.transaction = () => Promise.reject(new Error('disk busy'));
		await screen.save();
		expect(screen.result).toEqual({
			ok: false,
			text: 'The changes could not be saved. Nothing was changed.'
		});
		expect(screen.saving).toBe(false);
	});

	it('says the changes were saved when the donor cannot be read back', async () => {
		await screen.load(alex);
		if (!screen.fields) throw new Error('The form did not load.');
		screen.fields.name = 'Alex Q. Sample';
		const select = sql.select.bind(sql);
		sql.select = () => Promise.reject(new Error('disk busy'));
		await screen.save();
		sql.select = select;
		expect(screen.result).toEqual({
			ok: false,
			text: 'Saved. This screen could not be updated. Open it again to see the change.'
		});
		expect(sql.all('SELECT display_name FROM donors')).toEqual([
			{ display_name: 'Alex Q. Sample' }
		]);
	});
});
