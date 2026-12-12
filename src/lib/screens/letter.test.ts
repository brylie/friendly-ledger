// The Letter preview's state and actions against a real SQLite database
// (docs/screens/letter-preview.md). All names and amounts are fake.

import { beforeEach, describe, expect, it } from 'vitest';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import { LetterScreen, type WriteLetters } from './letter.svelte.ts';

let sql: TestSql;
let screen: LetterScreen;

function donor(name: string, cents: number): number {
	sql.run('INSERT INTO donors (display_name) VALUES (?)', [name]);
	const id = sql.all<{ id: number }>('SELECT last_insert_rowid() AS id')[0]?.id ?? 0;
	if (cents > 0) {
		sql.run(
			`INSERT INTO payments (source, date_local, time_zone, tax_year, gross_cents, donor_id, status)
			 VALUES ('check', '2026-03-04', 'America/Los_Angeles', 2026, ?, ?, 'confirmed')`,
			[cents, id]
		);
		sql.run(
			`INSERT INTO allocations (payment_id, account_code, amount_cents, source)
			 VALUES (last_insert_rowid(), '420', ?, 'user')`,
			[cents]
		);
	}
	return id;
}

beforeEach(() => {
	sql = createTestSql();
	screen = new LetterScreen(sql, () => '2027-01-12');
});

describe('LetterScreen', () => {
	it('loads the letter', async () => {
		const id = donor('Taylor Fictional', 5000);
		await screen.load(2026, id);
		expect(screen.failed).toBe(false);
		expect(screen.missing).toBe(false);
		expect(screen.view?.name).toBe('Taylor Fictional');
		expect(screen.view?.summary.totalCents).toBe(5000);
		expect(screen.view?.letter).not.toBeNull();
	});

	it('loads a donor who gets no letter', async () => {
		const id = donor('Devon Sample', 0);
		await screen.load(2026, id);
		expect(screen.view?.letter).toBeNull();
	});

	it('says when the donor is not in the app', async () => {
		await screen.load(2026, 999);
		expect(screen.missing).toBe(true);
		expect(screen.view).toBeNull();
	});

	it('says when the letter could not be loaded', async () => {
		sql.select = () => Promise.reject(new Error('disk busy'));
		await screen.load(2026, 1);
		expect(screen.failed).toBe(true);
	});

	it('saves the PDF under the donor name and year, and shows the message', async () => {
		const id = donor('Taylor Fictional', 5000);
		await screen.load(2026, id);
		const calls: { fileName: string; names: string[] }[] = [];
		const write: WriteLetters = (fileName, letters) => {
			calls.push({ fileName, names: letters.map((entry) => entry.name) });
			return Promise.resolve({ kind: 'ok', text: 'Saved /Fake/letter.pdf.' });
		};
		await screen.savePdf(write);
		expect(calls).toEqual([
			{ fileName: 'Taylor Fictional 2026 letter.pdf', names: ['Taylor Fictional'] }
		]);
		expect(screen.message).toEqual({ kind: 'ok', text: 'Saved /Fake/letter.pdf.' });
		expect(screen.busy).toBe(false);
	});

	it('shows no message when the save is cancelled', async () => {
		const id = donor('Taylor Fictional', 5000);
		await screen.load(2026, id);
		await screen.savePdf(() => Promise.resolve(null));
		expect(screen.message).toBeNull();
	});

	it('saves nothing for a donor who gets no letter', async () => {
		const id = donor('Devon Sample', 0);
		await screen.load(2026, id);
		let called = false;
		await screen.savePdf(() => {
			called = true;
			return Promise.resolve(null);
		});
		expect(called).toBe(false);
	});
});
