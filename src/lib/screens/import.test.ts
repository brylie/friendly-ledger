// The Import a PayPal file screen's state and actions against a real SQLite database and the fake
// fixture statement (docs/screens/import.md). The page passes in the file reading and the backup;
// here the tests pass fakes.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import type { ImportPlan } from '#lib/domain/import-plan.ts';
import { todo } from '#lib/todo.svelte.ts';
import {
	alsoInFileLine,
	ImportScreen,
	noId,
	otherCurrency,
	plural,
	range,
	taxYears,
	total
} from './import.svelte.ts';

const FIXTURE = path.resolve(import.meta.dirname, '../../../tests/fixtures/paypal-statement.csv');
const statement = readFileSync(FIXTURE, 'utf8');
const read = (text: string) => () => Promise.resolve(text);

let sql: TestSql;
let screen: ImportScreen;
let backups: number;
const backUp = () => {
	backups += 1;
	return Promise.resolve();
};

beforeEach(async () => {
	sql = createTestSql();
	screen = new ImportScreen(sql);
	backups = 0;
	await screen.refreshHistory();
});

function previewPlan(): ImportPlan {
	if (screen.step.name !== 'preview') throw new Error('No preview.');
	return screen.step.plan;
}

function count(table: string): number {
	return sql.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)[0]?.n ?? 0;
}

describe('ImportScreen', () => {
	it('starts on Choose file with an empty history', () => {
		expect(screen.step).toEqual({ name: 'choose' });
		expect(screen.stepNumber).toBe(1);
		expect(screen.historyLoaded).toBe(true);
		expect(screen.history).toEqual([]);
	});

	it('explains a history that cannot be read', async () => {
		const broken = new ImportScreen({
			...sql,
			select: () => Promise.reject(new Error('locked'))
		});
		await broken.refreshHistory();
		expect(broken.error).toBe('The list of imports could not be read.');
		expect(broken.historyLoaded).toBe(false);
	});

	it('previews the file and saves nothing', async () => {
		await screen.chooseFile('paypal-statement.csv', read(statement));
		expect(screen.step.name).toBe('preview');
		expect(screen.stepNumber).toBe(3);
		expect(previewPlan().payments.length).toBeGreaterThan(0);
		expect(count('payments')).toBe(0);
		expect(screen.busy).toBe(false);
		expect(screen.error).toBe('');
	});

	it('stops on a missing column, and on a file that is something else', async () => {
		await screen.chooseFile('a.csv', read(statement.replace('Transaction ID,', 'Txn,')));
		expect(screen.step).toEqual({ name: 'missing-columns', columns: ['Transaction ID'] });
		expect(screen.stepNumber).toBe(2);
		await screen.chooseFile('b.csv', read('Posting Date,Details,Debit\n1,2,3\n'));
		expect(screen.step).toEqual({ name: 'not-a-statement' });
	});

	it('explains a file that cannot be read', async () => {
		await screen.chooseFile('a.csv', () => Promise.reject(new Error('unreadable')));
		expect(screen.error).toBe('The file could not be read. Nothing was saved.');
		expect(screen.step).toEqual({ name: 'choose' });
		expect(screen.busy).toBe(false);
	});

	it('closes the open list when another file is chosen', async () => {
		await screen.chooseFile('paypal-statement.csv', read(statement));
		screen.toggle('new');
		expect(screen.shown).toBe('new');
		screen.toggle('duplicates');
		expect(screen.shown).toBe('duplicates');
		screen.toggle('duplicates');
		expect(screen.shown).toBeNull();
		screen.toggle('not-money-in');
		await screen.chooseFile('paypal-statement.csv', read(statement));
		expect(screen.shown).toBeNull();
	});

	it('backs up, imports, refreshes the history and the count to do, and undoes', async () => {
		await screen.chooseFile('paypal-statement.csv', read(statement));
		const plan = previewPlan();
		await screen.runImport('paypal-statement.csv', plan, backUp);
		expect(backups).toBe(1);
		expect(screen.step).toMatchObject({
			name: 'done',
			count: plan.payments.length,
			needsDecision: total(plan.summary.needsDecision)
		});
		expect(screen.stepNumber).toBe(4);
		expect(count('payments')).toBe(plan.payments.length);
		expect(screen.history.map((entry) => entry.fileName)).toEqual(['paypal-statement.csv']);
		expect(screen.doneEntry?.id).toBe(screen.history[0]?.id);
		expect(todo.count).toBe(plan.payments.length);

		const target = screen.doneEntry;
		if (!target) throw new Error('No history entry.');
		await screen.undo(target);
		expect(screen.message).toBe('The import of paypal-statement.csv was undone.');
		expect(screen.step).toEqual({ name: 'choose' });
		expect(screen.history).toEqual([]);
		expect(count('payments')).toBe(0);
		expect(todo.count).toBe(0);
	});

	it('imports even when the backup fails', async () => {
		await screen.chooseFile('paypal-statement.csv', read(statement));
		await screen.runImport('paypal-statement.csv', previewPlan(), () =>
			Promise.reject(new Error('no folder'))
		);
		expect(screen.step.name).toBe('done');
		expect(screen.error).toBe('');
	});

	it('explains an import that did not finish, and an undo that failed', async () => {
		await screen.chooseFile('paypal-statement.csv', read(statement));
		const plan = previewPlan();
		await screen.runImport('paypal-statement.csv', plan, backUp);
		await screen.runImport('paypal-statement.csv', plan, backUp);
		expect(screen.error).toBe(
			'The import did not finish. Nothing was saved. Try again, and if it happens again, restart the app.'
		);
		const target = screen.history[0];
		if (!target) throw new Error('No history entry.');
		await screen.undo({ ...target, id: 999 });
		expect(screen.error).toBe('The import could not be undone. Nothing was changed.');
		expect(screen.busy).toBe(false);
	});
});

describe('preview lines', () => {
	it('counts in words', () => {
		expect(plural(1, 'payment', 'payments')).toBe('1 payment');
		expect(plural(3, 'payment', 'payments')).toBe('3 payments');
		expect(total([{ count: 2 }, { count: 3 }])).toBe(5);
	});

	it('says what else is in the file', () => {
		expect(alsoInFileLine(0, 0, 0)).toBe('');
		expect(alsoInFileLine(1, 0, 0)).toBe('Also in this file: 1 new donor.');
		expect(alsoInFileLine(3, 1, 2)).toBe(
			'Also in this file: 3 new donors (1 possible match), and 2 new PayPal subscriptions. You look each subscription up in PayPal once.'
		);
	});

	it('shows a date range only when both ends are known', () => {
		expect(range('2026-01-03', '2026-12-31')).toBe('Jan 3, 2026 to Dec 31, 2026');
		expect(range(null, '2026-12-31')).toBe('');
	});

	it('counts the fixture payments in other currencies and without an ID, and names the tax years', async () => {
		await screen.chooseFile('paypal-statement.csv', read(statement));
		const plan = previewPlan();
		// Row 16 is in EUR and row 21 has no Transaction ID (tests/fixtures/README.md).
		expect(otherCurrency(plan)).toBe(1);
		expect(noId(plan)).toBe(1);
		expect(taxYears(plan)).toBe('2026');
	});
});
