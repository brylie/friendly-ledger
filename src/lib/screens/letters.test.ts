// The Year-end letters screen's state and actions against a real SQLite database
// (docs/screens/letters.md). All names, emails and amounts are fake.

import { beforeEach, describe, expect, it } from 'vitest';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import { yearTitle } from '#lib/domain/year-export.ts';
import { LettersScreen, type SaveFile } from './letters.svelte.ts';

let sql: TestSql;
let screen: LettersScreen;

/** A donor with one check of the year, confirmed as a contribution or still to do. */
function donor(name: string, cents: number, status = 'confirmed', year = 2026): number {
	sql.run('INSERT INTO donors (display_name) VALUES (?)', [name]);
	const id = sql.all<{ id: number }>('SELECT last_insert_rowid() AS id')[0]?.id ?? 0;
	sql.run('INSERT INTO donor_emails (donor_id, email) VALUES (?, ?)', [
		id,
		`${name.split(' ')[0]?.toLowerCase() ?? 'donor'}@example.com`
	]);
	sql.run(
		`INSERT INTO payments (source, date_local, time_zone, tax_year, gross_cents, donor_id, status)
		 VALUES ('check', ?, 'America/Los_Angeles', ?, ?, ?, ?)`,
		[`${year}-03-04`, year, cents, id, status]
	);
	if (status === 'confirmed') {
		sql.run(
			`INSERT INTO allocations (payment_id, account_code, amount_cents, source)
			 VALUES (last_insert_rowid(), '420', ?, 'user')`,
			[cents]
		);
	}
	return id;
}

/** A save that keeps what it was given and answers with a fake path. */
function recorder(): { save: SaveFile; names: string[] } {
	const names: string[] = [];
	return {
		names,
		save: (fileName, bytes) => {
			names.push(fileName);
			expect(bytes.length).toBeGreaterThan(0);
			return Promise.resolve(`/Fake/${fileName}`);
		}
	};
}

beforeEach(() => {
	sql = createTestSql();
	screen = new LettersScreen(sql, () => '2027-01-12');
});

describe('LettersScreen', () => {
	it('starts on last year and counts the letters not sent yet', async () => {
		donor('Alex Sample', 5000);
		donor('Devon Sample', 2500);
		await screen.load();
		expect(screen.failed).toBe(false);
		expect(screen.view?.year).toBe(2026);
		expect(screen.view?.letters.map((letter) => letter.name)).toEqual([
			'Alex Sample',
			'Devon Sample'
		]);
		expect(screen.drafts).toBe(2);
		expect(screen.blocked).toBe(false);
	});

	it('blocks printing while a payment of the year is to do', async () => {
		donor('Alex Sample', 5000);
		donor('Devon Sample', 2500, 'suggested');
		await screen.load();
		expect(screen.checklist?.toCategorize).toBe(1);
		expect(screen.blocked).toBe(true);
	});

	it('says when the letters could not be loaded', async () => {
		sql.select = () => Promise.reject(new Error('disk busy'));
		await screen.load();
		expect(screen.failed).toBe(true);
	});

	it('shows another year and clears both messages', async () => {
		donor('Alex Sample', 5000);
		donor('Devon Sample', 2500, 'confirmed', 2025);
		await screen.load();
		screen.message = { text: 'Saved /Fake/file.xlsx.', kind: 'ok' };
		screen.letterMessage = { text: 'Saved /Fake/file.pdf.', kind: 'ok' };
		await screen.chooseYear(2025);
		expect(screen.view?.year).toBe(2025);
		expect(screen.view?.letters.map((letter) => letter.name)).toEqual(['Devon Sample']);
		expect(screen.message).toBeNull();
		expect(screen.letterMessage).toBeNull();
	});

	it('exports the year, and says when nothing is categorized', async () => {
		await screen.load();
		const { save, names } = recorder();
		await screen.exportYear(2026, save);
		expect(names).toEqual([]);
		expect(screen.message).toEqual({
			text: 'No payments from 2026 are categorized yet. There is nothing to export.',
			kind: 'warn'
		});

		donor('Alex Sample', 5000);
		await screen.exportYear(2026, save);
		expect(names).toEqual([`${yearTitle(2026)}.xlsx`]);
		expect(screen.message).toEqual({ text: `Saved /Fake/${yearTitle(2026)}.xlsx.`, kind: 'ok' });
		expect(screen.exporting).toBe(false);
	});

	it('says nothing when the export is cancelled, and explains a failed one', async () => {
		donor('Alex Sample', 5000);
		await screen.load();
		await screen.exportYear(2026, () => Promise.resolve(null));
		expect(screen.message).toBeNull();
		await screen.exportYear(2026, () => Promise.reject(new Error('disk full')));
		expect(screen.message).toEqual({
			text: 'The file could not be saved. Choose another folder and try again.',
			kind: 'error'
		});
	});

	it('saves the letters not sent yet as one PDF', async () => {
		donor('Alex Sample', 5000);
		donor('Devon Sample', 2500);
		await screen.load();
		const calls: { fileName: string; names: string[] }[] = [];
		await screen.savePdf(2026, (fileName, letters) => {
			calls.push({ fileName, names: letters.map((entry) => entry.name) });
			return Promise.resolve({ kind: 'ok', text: 'Saved /Fake/Letters 2026.pdf.' });
		});
		expect(calls).toEqual([
			{ fileName: 'Letters 2026.pdf', names: ['Alex Sample', 'Devon Sample'] }
		]);
		expect(screen.letterMessage).toEqual({ kind: 'ok', text: 'Saved /Fake/Letters 2026.pdf.' });
		expect(screen.busy).toBe(false);

		await screen.savePdf(2026, () => Promise.reject(new Error('disk full')));
		expect(screen.letterMessage).toEqual({
			kind: 'error',
			text: 'The PDF could not be saved. Nothing was changed.'
		});
	});

	it('saves the recipient list', async () => {
		donor('Alex Sample', 5000);
		await screen.load();
		const { save, names } = recorder();
		await screen.saveRecipients(2026, save);
		expect(names).toEqual(['Letter recipients 2026.csv']);
		expect(screen.letterMessage).toEqual({
			kind: 'ok',
			text: 'Saved /Fake/Letter recipients 2026.csv.'
		});

		await screen.saveRecipients(2026, () => Promise.resolve(null));
		expect(screen.letterMessage).toBeNull();
		await screen.saveRecipients(2026, () => Promise.reject(new Error('disk full')));
		expect(screen.letterMessage).toEqual({
			kind: 'error',
			text: 'The recipient list could not be saved. Nothing was changed.'
		});
	});

	it('marks the letters as sent and loads them again', async () => {
		donor('Alex Sample', 5000);
		donor('Devon Sample', 2500);
		await screen.load();
		await screen.markSent(2026);
		expect(screen.letterMessage).toEqual({ kind: 'ok', text: '2 letters are marked as sent.' });
		expect(screen.drafts).toBe(0);

		donor('Taylor Fictional', 4500);
		await screen.load();
		await screen.markSent(2026);
		expect(screen.letterMessage).toEqual({ kind: 'ok', text: '1 letter is marked as sent.' });
	});

	it('says when the letters could not be marked as sent', async () => {
		donor('Alex Sample', 5000);
		await screen.load();
		sql.transaction = () => Promise.reject(new Error('disk busy'));
		await screen.markSent(2026);
		expect(screen.letterMessage).toEqual({
			kind: 'error',
			text: 'The letters could not be marked as sent. Nothing was changed.'
		});
		expect(screen.drafts).toBe(1);
		expect(screen.busy).toBe(false);
	});
});
