// The Record checks screen's state and actions against a real SQLite database
// (docs/screens/checks.md). All names, numbers and amounts are fake.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveBatch } from '#lib/db/checks.ts';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import { SPLIT } from '#lib/domain/checks.ts';
import { todo } from '#lib/todo.svelte.ts';
import { ChecksScreen, OTHER, type Row } from './checks.svelte.ts';

let sql: TestSql;
let screen: ChecksScreen;

beforeEach(async () => {
	sql = createTestSql();
	screen = new ChecksScreen(sql);
	await screen.load();
});

/** The one open deposit's rows. */
function rows(): Row[] {
	if (!screen.draft) throw new Error('No deposit is open.');
	return screen.draft.rows;
}

/** One row of the open deposit. */
function row(index: number): Row {
	const found = rows()[index];
	if (!found) throw new Error(`No row ${String(index)}.`);
	return found;
}

function rowWith(key: number | null): Row {
	const found = rows().find((entry) => entry.key === key);
	if (!found) throw new Error('No row with that key.');
	return found;
}

function fill(row: Row, values: Partial<Row>): void {
	Object.assign(row, values);
}

/** A new deposit of Nov 21, 2026 with one check from Pat Example. */
function startNovember(): void {
	screen.startBatch();
	if (!screen.draft) throw new Error('No deposit is open.');
	screen.draft.depositDate = '2026-11-21';
	fill(row(0), {
		date: '2026-11-12',
		donor: 'Pat Example',
		number: '902',
		amount: '75',
		accountCode: '420'
	});
}

async function reload(): Promise<void> {
	screen = new ChecksScreen(sql);
	await screen.load();
}

describe('ChecksScreen', () => {
	it('starts with no deposits and one blank row', () => {
		expect(screen.loaded).toBe(true);
		expect(screen.batches).toEqual([]);
		expect(screen.choices?.uses.map((use) => use.code)).toEqual(['420', '420.2', '400', '465']);
		screen.startBatch();
		expect(rows()).toHaveLength(1);
		expect(screen.read).toEqual([{ kind: 'blank' }]);
		expect(screen.canSave).toBe(false);
		expect(screen.saveLine).toBe('Enter the deposit date to save.');
		expect(screen.saveLabel).toBe('Save checks');
		expect(screen.balance.title).toBe('Not compared with the bank statement.');
	});

	it('says what is missing beside Save, in order', () => {
		screen.startBatch();
		if (!screen.draft) throw new Error('No deposit is open.');
		screen.draft.depositDate = '2026-11-21';
		expect(screen.saveLine).toBe('Enter at least one check to save.');
		screen.draft.expected = 'abc';
		expect(screen.expectedInvalid).toBe(true);
		expect(screen.saveLine).toBe(
			'Enter the deposit on the bank statement as an amount, for example 1250.00, or leave it empty.'
		);
		screen.draft.expected = '';
		fill(row(0), { date: '2026-11-12', donor: 'Pat Example', amount: '75' });
		expect(screen.saveLine).toBe('Fix the checks marked ⚠ to save.');
		fill(row(0), { accountCode: '420' });
		expect(screen.canSave).toBe(true);
		expect(screen.saveLine).toBe(
			'Checks with one choice are confirmed when saved. "Split…" checks go to Categorize.'
		);
	});

	it('compares with the bank statement and says "Save anyway" when they differ', () => {
		startNovember();
		if (!screen.draft) throw new Error('No deposit is open.');
		screen.draft.expected = '125.00';
		expect(screen.balance.matches).toBe(false);
		expect(screen.balance.title).toBe('$50.00 short of the bank statement.');
		expect(screen.saveLabel).toBe('Save anyway');
		screen.draft.expected = '75';
		expect(screen.balance.matches).toBe(true);
		expect(screen.saveLabel).toBe('Save checks');
	});

	it('tags the donor, and asks who wrote the check when two donors share the name', async () => {
		sql.run("INSERT INTO donors (id, display_name) VALUES (7, 'Pat Example')");
		await reload();
		startNovember();
		const first = row(0);
		expect(screen.donorTag(first)).toBe('Existing donor');
		first.donor = 'Sam Example';
		expect(screen.donorTag(first)).toBe('New donor');

		sql.run("INSERT INTO donors (id, display_name) VALUES (8, 'pat example')");
		await reload();
		startNovember();
		const twice = row(0);
		// One name for the two; the list offers the newer donor's spelling.
		expect(screen.donorNames).toEqual(['pat example']);
		expect(screen.sameName('Pat Example')).toHaveLength(2);
		expect(screen.donorTag(twice)).toBe('');
		expect(screen.saveLine).toBe('Choose who wrote the Pat Example check first.');
		twice.donorChoice = '8';
		expect(screen.donorTag(twice)).toBe('Existing donor');
		twice.donorChoice = 'new';
		expect(screen.donorTag(twice)).toBe('New donor');
	});

	it('shows the account under the choice, and "Other account…" shows every account', () => {
		startNovember();
		const first = row(0);
		expect(screen.useOf(first)).toBe('420');
		expect(screen.accountLine(first)).toBe('420 · Contributions- Individuals');
		screen.pickUse(first, SPLIT);
		expect(screen.accountLine(first)).toBe('Saved as "Needs your decision".');
		screen.pickUse(first, OTHER);
		expect(first.other).toBe(true);
		expect(first.accountCode).toBe('');
		expect(screen.useOf(first)).toBe(OTHER);
		first.accountCode = '420.31';
		expect(screen.accountLine(first)).toBe('');
	});

	it('adds and removes rows', () => {
		screen.startBatch();
		const first = row(0).key;
		const second = screen.addRow();
		expect(rows().map((row) => row.key)).toEqual([first, second]);
		screen.removeRow(first);
		expect(rows().map((row) => row.key)).toEqual([second]);
		screen.cancel();
		expect(screen.draft).toBeNull();
		expect(screen.addRow()).toBeNull();
	});

	it('remembers a date field left half typed until a new deposit starts', () => {
		screen.startBatch();
		expect(screen.looksEmpty('deposit', '')).toBe(true);
		screen.noteHalfTyped('deposit', true);
		expect(screen.looksEmpty('deposit', '')).toBe(false);
		expect(screen.looksEmpty('deposit', '2026-11-21')).toBe(false);
		screen.startBatch();
		expect(screen.looksEmpty('deposit', '')).toBe(true);
	});

	it('notes a check entered twice and names it beside Save', async () => {
		sql.run("INSERT INTO donors (id, display_name) VALUES (7, 'Alex Sample')");
		await saveBatch(sql, {
			id: null,
			depositDate: '2026-03-03',
			expectedCents: null,
			entries: [
				{
					id: null,
					donorChoice: null,
					dateLocal: '2026-03-01',
					donorName: 'Alex Sample',
					checkNumber: '1042',
					amountCents: 5000,
					accountCode: '420'
				}
			]
		});
		await reload();
		startNovember();
		fill(row(0), { donor: 'Alex Sample', number: '1042' });
		expect(screen.repeats).toEqual([
			'Check no. 1042 from Alex Sample is already saved, in the deposit of Mar 3, 2026. If it is the same check, remove this row.'
		]);
		expect(screen.saveLabel).toBe('Save anyway');
		expect(screen.canSave).toBe(true);
		expect(screen.saveLine).toBe(
			'Check 1 may be entered twice. Look at the note under it before you save.'
		);
	});

	it('saves a deposit, lists it and opens it again', async () => {
		startNovember();
		const key = screen.addRow();
		const second = rowWith(key);
		fill(second, { date: '2026-11-13', donor: 'Sam Example', amount: '50.5', accountCode: '465' });
		await screen.save();
		expect(screen.error).toBe('');
		expect(screen.saved).toBe('Saved the deposit of Nov 21, 2026: 2 checks, $125.50.');
		expect(screen.draft).toBeNull();
		expect(screen.batches).toHaveLength(1);

		const id = screen.batches[0]?.id ?? 0;
		sql.run("UPDATE payments SET check_number = NULL WHERE payer_name_raw = 'Sam Example'");
		sql.run("UPDATE allocations SET account_code = '420.31' WHERE amount_cents = 5050");
		await screen.openBatch(id);
		expect(screen.saved).toBe('');
		expect(screen.draft?.id).toBe(id);
		expect(screen.draft?.expected).toBe('');
		expect(
			rows().map((row) => [row.donor, row.number, row.amount, row.accountCode, row.other])
		).toEqual([
			['Pat Example', '902', '75.00', '420', false],
			['Sam Example', '', '50.50', '420.31', true]
		]);
	});

	it('says "1 check" for a deposit of one check', async () => {
		startNovember();
		await screen.save();
		expect(screen.saved).toBe('Saved the deposit of Nov 21, 2026: 1 check, $75.00.');
	});

	it('counts a "Split…" check in the payments to do', async () => {
		startNovember();
		screen.pickUse(row(0), SPLIT);
		await screen.save();
		await vi.waitFor(() => {
			expect(todo.count).toBe(1);
		});
	});

	it('deletes a deposit', async () => {
		startNovember();
		await screen.save();
		await screen.openBatch(screen.batches[0]?.id ?? 0);
		await screen.remove();
		expect(screen.saved).toBe('Deleted the deposit of Nov 21, 2026.');
		expect(screen.draft).toBeNull();
		expect(screen.batches).toEqual([]);
	});

	it('explains a deposit in a closed month, and keeps it open', async () => {
		startNovember();
		await screen.save();
		const id = screen.batches[0]?.id ?? 0;
		sql.run("UPDATE months SET status = 'closed' WHERE year = 2026 AND month = 11");
		await screen.openBatch(id);
		await screen.save();
		expect(screen.error).toBe(
			'The deposit was not saved. November 2026 is closed. Reopen it to change this deposit.'
		);
		expect(screen.draft).not.toBeNull();
		await screen.remove();
		expect(screen.error).toBe(
			'The deposit was not deleted. November 2026 is closed. Reopen it to change this deposit.'
		);
		expect(screen.busy).toBe(false);
	});

	it('reports a database it cannot read', async () => {
		const broken = new ChecksScreen({
			select: () => Promise.reject(new Error('Fake failure.')),
			transaction: () => Promise.resolve()
		});
		await broken.load();
		expect(broken.loaded).toBe(true);
		expect(broken.error).toBe('The checks could not be read. Fake failure.');
	});
});
