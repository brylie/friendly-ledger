// The Letter preview's state and actions (docs/screens/letter-preview.md, D83): one donor's letter
// and saving it as a PDF. The page in src/routes/letters/[year]/[donor]/ shows this state. The PDF
// is written by the `write` function the page passes in, so this module needs no Tauri.
import { loadLetter, type LetterView } from '#lib/db/letters.ts';
import type { Sql } from '#lib/db/sql.ts';
import type { LetterDocument } from '#lib/domain/letter.ts';

export interface LetterMessage {
	text: string;
	kind: 'ok' | 'error';
}

/** Saves the letters as one PDF. The message to show, or null when the editor cancelled. */
export type WriteLetters = (
	fileName: string,
	letters: readonly { name: string; letter: LetterDocument }[]
) => Promise<LetterMessage | null>;

export class LetterScreen {
	view = $state.raw<LetterView | null>(null);
	missing = $state(false);
	failed = $state(false);
	busy = $state(false);
	message = $state<LetterMessage | null>(null);

	constructor(
		private readonly sql: Sql,
		private readonly today: () => string
	) {}

	async load(year: number, donorId: number): Promise<void> {
		this.failed = false;
		this.missing = false;
		this.view = null;
		this.message = null;
		try {
			this.view = await loadLetter(this.sql, year, donorId, this.today());
			this.missing = this.view === null;
		} catch {
			this.failed = true;
		}
	}

	async savePdf(write: WriteLetters): Promise<void> {
		const shown = this.view;
		if (!shown?.letter) return;
		this.busy = true;
		this.message = null;
		this.message = await write(`${shown.name} ${shown.year} letter.pdf`, [
			{ name: shown.name, letter: shown.letter }
		]);
		this.busy = false;
	}
}
