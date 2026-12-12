// The Close month screen's state and actions against a real SQLite database
// (docs/screens/close-month.md). All names and amounts are fake.

import { beforeEach, describe, expect, it } from 'vitest';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import { CloseScreen } from './close.svelte.ts';

let sql: TestSql;
let screen: CloseScreen;

/** One PayPal payment of November 2026, confirmed or still to do. */
function payment(id: number, status: 'confirmed' | 'suggested'): void {
	sql.run('INSERT INTO donors (id, display_name) VALUES (?, ?)', [id, `Donor ${id} Example`]);
	sql.run(
		`INSERT INTO payments (id, source, external_id, date_local, time_local, time_zone, tax_year,
		   gross_cents, fee_cents, payer_name_raw, donor_id, status, month_id)
		 VALUES (?, 'paypal', ?, '2026-11-14', '10:00:00', 'America/Los_Angeles', 2026, 2500, -103, ?, ?, ?, 1)`,
		[id, `FAKE${String(id).padStart(13, '0')}`, `Donor ${id} Example`, id, status]
	);
	if (status === 'confirmed') {
		sql.run(
			`INSERT INTO allocations (payment_id, account_code, class, amount_cents, source, sort_order)
			 VALUES (?, '420', 'magazine', 2500, 'user', 0)`,
			[id]
		);
	}
}

beforeEach(() => {
	sql = createTestSql();
	sql.run('INSERT INTO months (id, year, month) VALUES (1, 2026, 11)');
	screen = new CloseScreen(sql, () => '2026-12-12');
});

describe('CloseScreen', () => {
	it('asks to categorize first while a payment is to do', async () => {
		payment(1, 'confirmed');
		payment(2, 'suggested');
		await screen.load('2026-11');
		expect(screen.name).toBe('November');
		expect(screen.line).toBe(
			'Categorize these payments first. Then you can export the sheet and close.'
		);
		expect(screen.canExport).toBe(false);
		await screen.close();
		expect(screen.view?.closed).toBe(false);
		expect(screen.message).toBeNull();
	});

	it('exports, closes and reopens a month', async () => {
		payment(1, 'confirmed');
		await screen.load('2026-11');
		expect(screen.canExport).toBe(true);

		const saved: string[] = [];
		await screen.exportSheet((name, bytes) => {
			saved.push(name);
			expect(bytes.length).toBeGreaterThan(0);
			return Promise.resolve(`/Fake/${name}`);
		});
		expect(saved).toEqual([`${screen.view?.title}.xlsx`]);
		expect(screen.message).toEqual({ text: `Saved /Fake/${saved[0]}.`, kind: 'ok' });

		await screen.close();
		expect(screen.view?.closed).toBe(true);
		expect(screen.message?.text).toBe(
			'November is closed. Its payments are locked, so the letters and the export stay in step.'
		);
		expect(screen.line).toBe(
			'This month is closed and sent to the bookkeeper. Reopen it to change a payment.'
		);

		await screen.reopen();
		expect(screen.view?.closed).toBe(false);
		expect(screen.message?.text).toBe(
			'November is open again. Export the sheet again after you change a payment.'
		);
	});

	it('says nothing when the save is cancelled, and explains a failed save', async () => {
		payment(1, 'confirmed');
		await screen.load('2026-11');
		await screen.exportSheet(() => Promise.resolve(null));
		expect(screen.message).toBeNull();
		await screen.exportSheet(() => Promise.reject(new Error('disk full')));
		expect(screen.message).toEqual({
			text: 'The file could not be saved. Choose another folder and try again.',
			kind: 'error'
		});
		expect(screen.busy).toBe(false);
	});
});
