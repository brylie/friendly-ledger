// The Year-end letters screen's state and actions (docs/screens/letters.md, D83): who gets a
// letter, the checklist before sending, the exports and "Mark as sent". The page in
// src/routes/letters/ shows this state; the dialog stays there. Files are saved through the
// functions the page passes in, so this module needs no Tauri.
import {
	listTaxYears,
	lettersToPrint,
	loadLetters,
	loadRecipients,
	markLettersSent,
	printingBlocked,
	startYear,
	type LettersView
} from '#lib/db/letters.ts';
import type { Sql } from '#lib/db/sql.ts';
import { loadYearExport } from '#lib/db/year-export.ts';
import type { LetterDocument } from '#lib/domain/letter.ts';
import { recipientsCsv } from '#lib/domain/recipients.ts';
import { writeXlsx } from '#lib/domain/xlsx.ts';
import { yearSheetData, yearTitle } from '#lib/domain/year-export.ts';
import { NOT_SHOWN } from '#lib/screens/not-shown.ts';

export interface LetterMessage {
	text: string;
	kind: 'ok' | 'error';
}

/** Saves the bytes under a name the editor may change. The saved name, or null when she cancels. */
export type SaveFile = (fileName: string, bytes: Uint8Array) => Promise<string | null>;

/** Saves the letters as one PDF. The message to show, or null when the editor cancelled. */
export type WriteLetters = (
	fileName: string,
	letters: readonly { name: string; letter: LetterDocument }[]
) => Promise<LetterMessage | null>;

export function count(n: number, one: string, many: string): string {
	return `${n} ${n === 1 ? one : many}`;
}

export class LettersScreen {
	view = $state.raw<LettersView | null>(null);
	failed = $state(false);
	exporting = $state(false);
	/** The message after the last export. */
	message = $state<{ text: string; kind: 'ok' | 'warn' | 'error' } | null>(null);
	busy = $state(false);
	/** The message after the last letter save or "Mark as sent". */
	letterMessage = $state<LetterMessage | null>(null);

	checklist = $derived(this.view?.checklist ?? null);
	blocked = $derived(this.checklist !== null && printingBlocked(this.checklist));
	drafts = $derived(this.view?.letters.filter((letter) => letter.sentAt === null).length ?? 0);

	constructor(
		private readonly sql: Sql,
		private readonly today: () => string
	) {}

	async load(year: number | null = this.view?.year ?? null): Promise<void> {
		this.failed = false;
		this.message = null;
		try {
			this.view = await loadLetters(
				this.sql,
				year ?? startYear(await listTaxYears(this.sql), this.today())
			);
		} catch {
			this.failed = true;
		}
	}

	/** Shows another tax year. */
	chooseYear(year: number): Promise<void> {
		this.message = null;
		this.letterMessage = null;
		return this.load(year);
	}

	/** Saves every categorized payment of the year where the editor chooses (D79). */
	async exportYear(year: number, save: SaveFile): Promise<void> {
		this.exporting = true;
		this.message = null;
		try {
			const rows = await loadYearExport(this.sql, year);
			if (rows.length === 0) {
				this.message = {
					text: `No payments from ${year} are categorized yet. There is nothing to export.`,
					kind: 'warn'
				};
			} else {
				const saved = await save(`${yearTitle(year)}.xlsx`, writeXlsx(yearSheetData(year, rows)));
				if (saved !== null) this.message = { text: `Saved ${saved}.`, kind: 'ok' };
			}
		} catch {
			this.message = {
				text: 'The file could not be saved. Choose another folder and try again.',
				kind: 'error'
			};
		}
		this.exporting = false;
	}

	/** Runs one save or change, and shows its message. */
	private async act(work: () => Promise<LetterMessage | null>): Promise<void> {
		this.busy = true;
		this.letterMessage = null;
		this.letterMessage = await work();
		this.busy = false;
	}

	savePdf(year: number, write: WriteLetters): Promise<void> {
		return this.act(async () => {
			try {
				const letters = await lettersToPrint(this.sql, year, this.today());
				return await write(`Letters ${year}.pdf`, letters);
			} catch {
				return { kind: 'error', text: 'The PDF could not be saved. Nothing was changed.' };
			}
		});
	}

	saveRecipients(year: number, save: SaveFile): Promise<void> {
		return this.act(async () => {
			try {
				const csv = recipientsCsv(await loadRecipients(this.sql, year));
				const saved = await save(`Letter recipients ${year}.csv`, new TextEncoder().encode(csv));
				return saved === null ? null : { kind: 'ok', text: `Saved ${saved}.` };
			} catch {
				return {
					kind: 'error',
					text: 'The recipient list could not be saved. Nothing was changed.'
				};
			}
		});
	}

	markSent(year: number): Promise<void> {
		return this.act(async () => {
			try {
				const n = await markLettersSent(this.sql, year, this.today());
				const text = `${count(n, 'letter is', 'letters are')} marked as sent.`;
				try {
					await this.load(year);
				} catch {
					return { kind: 'error', text: `${text} ${NOT_SHOWN}` };
				}
				return { kind: 'ok', text };
			} catch {
				return {
					kind: 'error',
					text: 'The letters could not be marked as sent. Nothing was changed.'
				};
			}
		});
	}
}
