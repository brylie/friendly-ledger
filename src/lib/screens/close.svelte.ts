// The Close month screen's state and actions (docs/screens/close-month.md, D83). The page in
// src/routes/close/ shows this state. Saving the file goes through the `save` function the page
// passes in, so this module needs no Tauri.
import {
	closeMonth,
	loadClose,
	MonthNotReady,
	reopenMonth,
	type CloseView
} from '#lib/db/close.ts';
import { loadHome } from '#lib/db/home.ts';
import type { Sql } from '#lib/db/sql.ts';
import { sheetData } from '#lib/domain/coded-sheet.ts';
import { currentMonth, nameOfMonth } from '#lib/domain/home.ts';
import { writeXlsx } from '#lib/domain/xlsx.ts';
import { refreshTodo } from '#lib/todo.svelte.ts';

/** Saves the bytes under a name the editor may change. The saved name, or null when she cancels. */
export type SaveFile = (fileName: string, bytes: Uint8Array) => Promise<string | null>;

export class CloseScreen {
	view = $state.raw<CloseView | null>(null);
	failed = $state(false);
	busy = $state(false);
	/** The message after the last action. */
	message = $state<{ text: string; kind: 'ok' | 'error' } | null>(null);

	name = $derived(this.view ? nameOfMonth(this.view.month) : '');

	line = $derived.by(() => {
		const view = this.view;
		if (!view) return '';
		if (view.closed) {
			return 'This month is closed and sent to the bookkeeper. Reopen it to change a payment.';
		}
		if (view.toCategorize > 0) {
			return 'Categorize these payments first. Then you can export the sheet and close.';
		}
		return 'All payments are categorized. Export the PayPal sheet, then close the month.';
	});

	canExport = $derived(
		this.view !== null && this.view.toCategorize === 0 && this.view.rows.length > 0
	);

	constructor(
		private readonly sql: Sql,
		private readonly today: () => string
	) {}

	/** "2026-11" in the address, or the month Home is working on. */
	private async targetMonth(param: string | null): Promise<{ year: number; month: number }> {
		const match = /^(\d{4})-(\d{2})$/.exec(param ?? '');
		if (match) return { year: Number(match[1]), month: Number(match[2]) };
		const now = this.today();
		const home = await loadHome(this.sql, now);
		const working = currentMonth(home.months);
		return working
			? { year: home.year, month: working.month }
			: { year: Number(now.slice(0, 4)), month: Number(now.slice(5, 7)) };
	}

	/** Loads the month the address names ("2026-11"), or the month Home is working on. */
	async load(param: string | null): Promise<void> {
		this.message = null;
		try {
			const { year, month } = await this.targetMonth(param);
			this.view = await loadClose(this.sql, year, month);
		} catch {
			this.failed = true;
		}
	}

	private async act(
		change: (year: number, month: number) => Promise<void>,
		done: string,
		failure: string
	): Promise<void> {
		if (!this.view) return;
		const { year, month } = this.view;
		this.busy = true;
		this.message = null;
		try {
			await change(year, month);
			this.message = { text: done, kind: 'ok' };
		} catch (problem) {
			if (!(problem instanceof MonthNotReady)) this.message = { text: failure, kind: 'error' };
		}
		this.view = await loadClose(this.sql, year, month).catch(() => this.view);
		void refreshTodo(this.sql);
		this.busy = false;
	}

	close(): Promise<void> {
		return this.act(
			(year, month) => closeMonth(this.sql, year, month),
			`${this.name} is closed. Its payments are locked, so the letters and the export stay in step.`,
			'The month could not be closed. Nothing was changed.'
		);
	}

	reopen(): Promise<void> {
		return this.act(
			(year, month) => reopenMonth(this.sql, year, month),
			`${this.name} is open again. Export the sheet again after you change a payment.`,
			'The month could not be reopened. Nothing was changed.'
		);
	}

	async exportSheet(save: SaveFile): Promise<void> {
		const view = this.view;
		if (!view) return;
		this.busy = true;
		this.message = null;
		try {
			const bytes = writeXlsx(sheetData(view.title, view.rows));
			const saved = await save(`${view.title}.xlsx`, bytes);
			if (saved !== null) this.message = { text: `Saved ${saved}.`, kind: 'ok' };
		} catch {
			this.message = {
				text: 'The file could not be saved. Choose another folder and try again.',
				kind: 'error'
			};
		}
		this.busy = false;
	}
}
