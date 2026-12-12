// The Home screen's state and actions against a real SQLite database (docs/screens/home.md).
// All names and amounts are fake.

import { beforeEach, describe, expect, it } from 'vitest';
import type { FolderStatus } from '#lib/domain/backups.ts';
import { checklist } from '#lib/domain/home.ts';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import { HomeScreen, spoken } from './home.svelte.ts';

let sql: TestSql;
let screen: HomeScreen;

const NOW = new Date(2026, 11, 12, 9, 0);

/** One backup folder with a copy from yesterday. */
const fine: FolderStatus = {
	slot: 1,
	path: '/Fake/Backup drive',
	name: 'Backup drive',
	found: true,
	newest: '2026-12-11-160500',
	failed: false
};

function noFolders(): Promise<FolderStatus[]> {
	return Promise.resolve([]);
}

function fineFolders(): Promise<FolderStatus[]> {
	return Promise.resolve([fine]);
}

/** One PayPal payment in a month of 2026. */
function payment(id: number, monthId: number, date: string, status: string): void {
	sql.run('INSERT INTO donors (id, display_name) VALUES (?, ?)', [id, `Donor ${id} Example`]);
	sql.run(
		`INSERT INTO payments (id, source, external_id, date_local, time_local, time_zone, tax_year,
		   gross_cents, fee_cents, payer_name_raw, donor_id, status, month_id)
		 VALUES (?, 'paypal', ?, ?, '10:00:00', 'America/Los_Angeles', 2026, 2500, -103, ?, ?, ?, ?)`,
		[id, `FAKE${String(id).padStart(13, '0')}`, date, `Donor ${id} Example`, id, status, monthId]
	);
}

beforeEach(() => {
	sql = createTestSql();
	screen = new HomeScreen(
		sql,
		() => '2026-12-12',
		() => NOW
	);
});

describe('HomeScreen', () => {
	it('shows this year with no month to work on before the first import', async () => {
		await screen.load(fineFolders);
		expect(screen.failed).toBe(false);
		expect(screen.home?.year).toBe(2026);
		expect(screen.current).toBeNull();
		expect(screen.next).toBeNull();
		expect(screen.attention).toEqual([]);
		expect(screen.backups).toEqual([fine]);
	});

	it('works on the earliest open month, and shows a month the editor chose', async () => {
		sql.run('INSERT INTO months (id, year, month) VALUES (1, 2026, 10), (2, 2026, 11)');
		payment(1, 1, '2026-10-03', 'suggested');
		payment(2, 2, '2026-11-14', 'suggested');
		await screen.load(fineFolders);
		expect(screen.working?.month).toBe(10);
		expect(screen.current?.month).toBe(10);
		expect(screen.next).toEqual({
			key: 'categorize',
			label: 'Next step: categorize 1 October payment'
		});
		const current = screen.current;
		if (!current) throw new Error('No month is shown.');
		expect(checklist(current).map((step) => screen.progressOf(step))).toEqual([
			'done',
			'now',
			'later',
			'later'
		]);
		expect(spoken(current)).toBe('October, to do, 1 to categorize');

		screen.chosen = 11;
		expect(screen.current?.month).toBe(11);
		expect(screen.monthKey(11)).toBe('2026-11');
	});

	it('reopens a closed month and shows it', async () => {
		sql.run("INSERT INTO months (id, year, month, status) VALUES (1, 2026, 11, 'closed')");
		payment(1, 1, '2026-11-14', 'confirmed');
		sql.run('INSERT INTO months (id, year, month) VALUES (2, 2026, 12)');
		payment(2, 2, '2026-12-01', 'suggested');
		await screen.load(fineFolders);
		expect(screen.current?.month).toBe(12);

		await screen.reopen(11);
		expect(screen.message).toEqual({ text: 'November is open again.', kind: 'ok' });
		expect(screen.chosen).toBe(11);
		expect(screen.current?.month).toBe(11);
		expect(screen.current?.closed).toBe(false);
		expect(screen.busy).toBe(false);
	});

	it('says when a month could not be reopened', async () => {
		sql.run("INSERT INTO months (id, year, month, status) VALUES (1, 2026, 11, 'closed')");
		payment(1, 1, '2026-11-14', 'confirmed');
		await screen.load(fineFolders);
		sql.transaction = () => Promise.reject(new Error('disk busy'));
		await screen.reopen(11);
		expect(screen.message).toEqual({
			text: 'The month could not be reopened. Nothing was changed.',
			kind: 'error'
		});
		expect(screen.busy).toBe(false);
	});

	it('says a month was reopened when Home cannot read it back', async () => {
		sql.run("INSERT INTO months (id, year, month, status) VALUES (1, 2026, 11, 'closed')");
		payment(1, 1, '2026-11-14', 'confirmed');
		await screen.load(fineFolders);
		const select = sql.select.bind(sql);
		sql.select = () => Promise.reject(new Error('disk busy'));
		await screen.reopen(11);
		sql.select = select;
		expect(screen.message).toEqual({
			text: 'November is open again. This screen could not be updated. Open it again to see the change.',
			kind: 'error'
		});
		expect(sql.all('SELECT status FROM months WHERE id = 1')).toEqual([{ status: 'open' }]);
	});

	it('lists possible duplicate donors with the payment that asks about them', async () => {
		sql.run('INSERT INTO months (id, year, month) VALUES (1, 2026, 11)');
		payment(1, 1, '2026-11-14', 'suggested');
		payment(2, 1, '2026-11-02', 'suggested');
		sql.run('UPDATE donors SET possible_match_donor_id = 1 WHERE id = 2');
		await screen.load(fineFolders);
		expect(screen.attention).toEqual([
			{
				count: 1,
				title: '1 possible duplicate donor',
				text: 'Check whether they are the same person.',
				route: '/categorize?payment=2',
				action: 'Open payment'
			}
		]);

		sql.run('UPDATE donors SET possible_match_donor_id = 2 WHERE id = 1');
		await screen.load(fineFolders);
		expect(screen.attention.map((row) => row.title)).toEqual(['2 possible duplicate donors']);
	});

	it('opens Categorize payments when a possible duplicate donor has no payment', async () => {
		sql.run('INSERT INTO donors (id, display_name) VALUES (1, ?), (2, ?)', [
			'Alex Sample',
			'Alex Sample'
		]);
		sql.run('UPDATE donors SET possible_match_donor_id = 1 WHERE id = 2');
		await screen.load(fineFolders);
		expect(screen.attention.map((row) => row.route)).toEqual(['/categorize']);
	});

	it('lists PayPal subscriptions that are not linked to a plan', async () => {
		sql.run('INSERT INTO months (id, year, month) VALUES (1, 2026, 11)');
		payment(1, 1, '2026-11-14', 'confirmed');
		payment(2, 1, '2026-11-15', 'confirmed');
		sql.run("UPDATE payments SET reference_txn_id = 'I-FAKESUB00001' WHERE id = 1");
		await screen.load(fineFolders);
		expect(screen.attention).toEqual([
			{
				count: 1,
				title: '1 PayPal subscription is not linked to a plan',
				text: 'Its payment is confirmed, but two plans share the price. Choose the plan on the payment.',
				route: '/categorize',
				action: 'Open payments'
			}
		]);

		sql.run("UPDATE payments SET reference_txn_id = 'I-FAKESUB00002' WHERE id = 2");
		await screen.load(fineFolders);
		expect(screen.attention.map((row) => row.title)).toEqual([
			'2 PayPal subscriptions are not linked to a plan'
		]);
	});

	it('lists deposits that do not match the bank statement', async () => {
		sql.run(
			`INSERT INTO check_batches (id, deposit_date, expected_total_cents, status)
			 VALUES (1, '2026-11-20', 5000, 'saved')`
		);
		await screen.load(fineFolders);
		expect(screen.attention).toEqual([
			{
				count: 1,
				title: '1 deposit does not match the bank statement',
				text: 'A missing check or a typing mistake is the usual cause.',
				route: '/checks',
				action: 'Open checks'
			}
		]);

		sql.run(
			`INSERT INTO check_batches (id, deposit_date, expected_total_cents, status)
			 VALUES (2, '2026-11-27', 7500, 'saved')`
		);
		await screen.load(fineFolders);
		expect(screen.attention.map((row) => row.title)).toEqual([
			'2 deposits do not match the bank statement'
		]);
	});

	it('asks for a look at the backups when no folder is chosen', async () => {
		await screen.load(noFolders);
		expect(screen.attention).toEqual([
			{
				count: 1,
				title: 'Backups need a look',
				text: 'No backup folder is chosen. Choose an external drive and an iCloud Drive folder.',
				route: '/settings#backups',
				action: 'Open Settings'
			}
		]);
	});

	it('shows no backup line when the folders could not be read', async () => {
		await screen.load(() => Promise.reject(new Error('no access')));
		expect(screen.backups).toBeNull();
		expect(screen.attention).toEqual([]);
	});

	it('says the database could not be read, and still reads the backups', async () => {
		sql.select = () => Promise.reject(new Error('disk busy'));
		await screen.load(fineFolders);
		expect(screen.failed).toBe(true);
		expect(screen.backups).toEqual([fine]);
	});
});
