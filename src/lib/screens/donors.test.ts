// The Donors screen's merge flow against a real SQLite database (docs/screens/donors.md,
// "Merge two donors"). All names, emails and amounts are fake.

import { beforeEach, describe, expect, it } from 'vitest';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import type { DonorView } from '#lib/db/donors.ts';
import { addressLine, DonorsScreen } from './donors.svelte.ts';

let sql: TestSql;
let screen: DonorsScreen;
let robin: number;
let placeholder: number;

function donor(name: string, email: string, street: string | null): number {
	sql.run('INSERT INTO donors (display_name, address_line1, city) VALUES (?, ?, ?)', [
		name,
		street,
		street === null ? null : 'Springfield'
	]);
	const id = sql.all<{ id: number }>('SELECT last_insert_rowid() AS id')[0]?.id ?? 0;
	sql.run('INSERT INTO donor_emails (donor_id, email) VALUES (?, ?)', [id, email]);
	sql.run(
		`INSERT INTO payments (source, date_local, time_zone, tax_year, gross_cents, donor_id, status)
		 VALUES ('check', '2026-03-04', 'America/Los_Angeles', 2026, 2500, ?, 'confirmed')`,
		[id]
	);
	sql.run(
		`INSERT INTO allocations (payment_id, account_code, amount_cents, source)
		 VALUES (last_insert_rowid(), '420', 2500, 'user')`
	);
	return id;
}

beforeEach(async () => {
	sql = createTestSql();
	robin = donor('Robin Placeholder', 'robin@example.com', null);
	placeholder = donor('R. Placeholder', 'r.placeholder@example.org', '12 Example Street');
	screen = new DonorsScreen(sql, () => '2027-01-20');
	await screen.load();
});

describe('DonorsScreen merge', () => {
	it('ticks at most two donors and keeps the ticks while searching', () => {
		screen.toggle(robin);
		screen.search = 'zzz';
		screen.toggle(placeholder);
		screen.toggle(999);
		expect(screen.ticked).toEqual([robin, placeholder]);
		expect(screen.tickedNames).toEqual(['Robin Placeholder', 'R. Placeholder']);
	});

	it('compares in list order, keeps the first name and the address that exists', async () => {
		screen.toggle(robin);
		screen.toggle(placeholder);
		expect(await screen.compare()).toBe(true);
		// "R. Placeholder" sorts first.
		expect(screen.pair?.map((entry) => entry.id)).toEqual([placeholder, robin]);
		expect(screen.keepName).toBe(placeholder);
		expect(screen.keepAddress).toBe(placeholder);
		expect(screen.blocked).toBeNull();
	});

	it('merges, says so, and undoes', async () => {
		screen.toggle(robin);
		screen.toggle(placeholder);
		await screen.compare();
		screen.keepName = robin;
		expect(await screen.merge()).toBe(true);
		expect(screen.saved?.text).toBe(
			'R. Placeholder and Robin Placeholder are now one donor: Robin Placeholder.'
		);
		expect(screen.donors?.map((entry) => [entry.name, entry.totalCents])).toEqual([
			['Robin Placeholder', 5000]
		]);
		expect(screen.ticked).toEqual([]);

		await screen.undo();
		expect(screen.saved?.text).toBe('The merge was undone.');
		expect(screen.donors).toHaveLength(2);
	});

	it('blocks a donor with a sent letter, with a plain reason', async () => {
		sql.run(
			`INSERT INTO letters (donor_id, tax_year, version, status, sent_at, method, snapshot)
			 VALUES (?, 2026, 1, 'sent', '2027-01-12', 'paper', '{"paymentIds":[]}')`,
			[robin]
		);
		screen.toggle(robin);
		screen.toggle(placeholder);
		await screen.compare();
		expect(screen.blocked).toBe(
			'Robin Placeholder has a sent letter. A sent letter keeps the donor it was sent to, so these donors cannot be merged.'
		);
		expect(await screen.merge()).toBe(false);
	});

	it('keeps "Undo" when the undo fails, so the editor can try again', async () => {
		screen.toggle(robin);
		screen.toggle(placeholder);
		await screen.compare();
		await screen.merge();
		const transaction = sql.transaction.bind(sql);
		sql.transaction = () => Promise.reject(new Error('disk busy'));
		await screen.undo();
		expect(screen.error).toBe('The merge could not be undone. Nothing was changed.');
		expect(screen.saved?.undo).not.toBeNull();
		sql.transaction = transaction;
		await screen.undo();
		expect(screen.saved?.text).toBe('The merge was undone.');
	});

	it('says when a merge can no longer be undone', async () => {
		screen.toggle(robin);
		screen.toggle(placeholder);
		await screen.compare();
		await screen.merge();
		sql.run('UPDATE donors SET merged_into_id = NULL WHERE id = ?', [robin]);
		await screen.undo();
		expect(screen.error).toBe('This merge cannot be undone any more.');
		expect(screen.saved).toBeNull();
	});

	it('keeps the message and "Undo" when the list does not load after a merge', async () => {
		screen.toggle(robin);
		screen.toggle(placeholder);
		await screen.compare();
		const select = sql.select.bind(sql);
		const transaction = sql.transaction.bind(sql);
		sql.transaction = async (statements) => {
			await transaction(statements);
			sql.select = () => Promise.reject(new Error('disk busy'));
		};
		expect(await screen.merge()).toBe(true);
		expect(screen.stale).toBe(true);
		expect(screen.failed).toBe(false);
		expect(screen.saved?.undo).not.toBeNull();
		sql.select = select;
		sql.transaction = transaction;
	});
});

describe('addressLine', () => {
	it('shows a city with no first address line, because the merge copies it', () => {
		const fields = {
			name: 'Robin Placeholder',
			greeting: '',
			addressLine1: '',
			addressLine2: '',
			city: 'Springfield',
			state: 'OR',
			postalCode: '97000',
			country: ''
		};
		expect(addressLine({ fields } as DonorView)).toBe('Springfield, OR 97000');
		expect(
			addressLine({ fields: { ...fields, city: '', state: '', postalCode: '' } } as DonorView)
		).toBe('No address');
	});
});
