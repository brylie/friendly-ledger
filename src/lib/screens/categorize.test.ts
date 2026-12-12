// The Categorize screen's state and actions against a real SQLite database holding the imported
// fixture (docs/screens/categorize.md). The page runs `remember()` in an $effect; here the tests
// call it after each step, as the effect would.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { countTodo } from '#lib/db/categorize-read.ts';
import { prepareImport, saveImport } from '#lib/db/import.ts';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import { todo } from '#lib/todo.svelte.ts';
import { CategorizeScreen, monthButton } from './categorize.svelte.ts';

const FIXTURE = path.resolve(import.meta.dirname, '../../../tests/fixtures/paypal-statement.csv');

let sql: TestSql;
let screen: CategorizeScreen;
let runs: number;

beforeEach(async () => {
	sql = createTestSql();
	const prepared = await prepareImport(sql, readFileSync(FIXTURE, 'utf8'));
	if (!prepared.ok) throw new Error('The fixture was not read.');
	await saveImport(sql, 'paypal-statement.csv', prepared.plan);
	runs = 0;
	screen = new CategorizeScreen(sql, () => {
		runs += 1;
		return Promise.resolve();
	});
	await screen.load();
	screen.remember();
});

/** The first suggested payment in the queue, opened in the one-at-a-time view. */
function openSuggested() {
	const payment = screen.queue.find((entry) => entry.status === 'suggested');
	if (!payment) throw new Error('The fixture has no suggested payment.');
	screen.openRow(payment);
	screen.remember();
	return payment;
}

describe('CategorizeScreen', () => {
	it('opens the earliest open month with payments to do, at the first payment', async () => {
		expect(screen.loaded).toBe(true);
		expect(screen.error).toBe('');
		expect(screen.monthKey).toBe('2026-10');
		expect(screen.current?.id).toBe(screen.queue[0]?.id);
		expect(todo.count).toBe(await countTodo(sql));
	});

	it('opens one given payment in its month, even outside the filter, and keeps it after the match is answered (#58)', async () => {
		const [match] = sql.all<{ id: number }>(
			`SELECT payments.id FROM payments JOIN donors ON donors.id = payments.donor_id
			 WHERE donors.possible_match_donor_id IS NOT NULL ORDER BY payments.date_local LIMIT 1`
		);
		if (!match) throw new Error('The fixture has no possible match.');
		// Confirmed first, so "To do" does not list it.
		const before = new CategorizeScreen(sql);
		await before.load(match.id);
		const payment = before.current;
		if (!payment) throw new Error('The payment did not open.');
		await before.confirm(payment, payment.lines, null);
		expect(before.error).toBe('');

		const opened = new CategorizeScreen(sql);
		await opened.load(match.id);
		expect(opened.filter).toBe('todo');
		expect(opened.current?.id).toBe(match.id);
		expect(opened.current?.status).toBe('confirmed');
		expect(opened.monthKey).toBe(opened.current?.dateLocal.slice(0, 7));
		const current = opened.current;
		if (!current?.donor?.possibleMatch) throw new Error('The match question is not shown.');

		await opened.answerMatch(current, false);
		expect(opened.current?.id).toBe(match.id);
		expect(opened.current?.donor?.possibleMatch).toBeNull();
	});

	it('confirm saves the payment, moves on, and updates the to-do count at once', async () => {
		const before = todo.count;
		const payment = openSuggested();
		await screen.confirm(payment, payment.lines, payment.suggestedPlanId);

		expect(screen.error).toBe('');
		expect(screen.saved?.text).toBe('Saved.');
		expect(screen.payments.find((entry) => entry.id === payment.id)?.status).toBe('confirmed');
		expect(screen.current?.id).not.toBe(payment.id);
		expect(todo.count).toBe(before - 1);
		expect(screen.countText).toContain(`${String(screen.month?.todo)} to do`);
		expect(runs).toBe(1);
	});

	it('undo puts a confirmed payment back and shows it again', async () => {
		const payment = openSuggested();
		const before = todo.count;
		await screen.confirm(payment, payment.lines, payment.suggestedPlanId);
		await screen.undoSaved();

		expect(screen.saved).toBeNull();
		expect(screen.payments.find((entry) => entry.id === payment.id)?.status).toBe('suggested');
		expect(screen.current?.id).toBe(payment.id);
		expect(todo.count).toBe(before);
	});

	it('skip shows the next payment in the queue and changes nothing', () => {
		const first = screen.current;
		screen.move(1);

		expect(screen.current?.id).toBe(screen.queue[1]?.id);
		expect(screen.current?.id).not.toBe(first?.id);
		expect(screen.payments.find((entry) => entry.id === first?.id)?.status).toBe(first?.status);
	});

	it('Back and Forward step through the payments seen, even one confirmed since', async () => {
		const payment = openSuggested();
		await screen.confirm(payment, payment.lines, payment.suggestedPlanId);
		screen.remember();
		const next = screen.current;
		expect(next?.id).not.toBe(payment.id);

		screen.goHistory(-1);
		screen.remember();
		expect(screen.current?.id).toBe(payment.id);
		expect(screen.current?.status).toBe('confirmed');
		expect(screen.pinned).toBe(true);

		screen.goHistory(1);
		screen.remember();
		expect(screen.current?.id).toBe(next?.id);
	});

	it('shows the database error in plain words when a change cannot be saved', async () => {
		const payment = openSuggested();
		sql.transaction = () => Promise.reject(new Error('disk I/O error'));
		await screen.confirm(payment, payment.lines, payment.suggestedPlanId);

		expect(screen.error).toBe('This could not be saved. Nothing was changed.');
		expect(screen.saved).toBeNull();
		expect(screen.busy).toBe(false);
		expect(runs).toBe(1);
	});
});

describe('monthButton', () => {
	it('names the month a month button goes to, with the year only when it changes', () => {
		expect(monthButton({ year: 2026, month: 9 }, 2026)).toEqual({
			short: 'Sep',
			full: 'September 2026'
		});
		expect(monthButton({ year: 2027, month: 1 }, 2026)).toEqual({
			short: 'Jan 2027',
			full: 'January 2027'
		});
	});
});
