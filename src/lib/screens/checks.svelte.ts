// The Record checks screen's state and actions (docs/screens/checks.md, D83): the list of
// deposits and the deposit being typed in. The page in src/routes/checks/ shows this state;
// focus, the "?" tip and the delete dialog stay there.
import {
	deleteBatch,
	listBatches,
	loadBatch,
	loadCheckChoices,
	loadSavedChecks,
	saveBatch,
	type BatchSummary,
	type CheckChoices,
	type DonorOption
} from '#lib/db/checks.ts';
import type { Sql } from '#lib/db/sql.ts';
import {
	batchBalance,
	donorKey,
	opensAsOther,
	parseCheckAmount,
	readCheckRow,
	repeatLine,
	repeatNotes,
	rowIdentity,
	saveBlocker,
	SPLIT,
	type CheckDraft,
	type CheckEntry,
	type SavedCheck
} from '#lib/domain/checks.ts';
import { formatDate } from '#lib/domain/import-plan.ts';
import { formatCents } from '#lib/domain/money.ts';
import { NOT_SHOWN } from '#lib/screens/not-shown.ts';
import { refreshTodo } from '#lib/todo.svelte.ts';

export interface Row extends CheckDraft {
	key: number;
	/** True while "Other account…" is chosen: the row then shows every income account. */
	other: boolean;
}

/** The value of "Other account…" in the menu "What it was for". */
export const OTHER = 'other';

interface Draft {
	id: number | null;
	depositDate: string;
	expected: string;
	rows: Row[];
}

/** Each name once, as the donors list offers it while she types (capitals do not count). */
function uniqueNames(donors: readonly DonorOption[]): string[] {
	return [...new Map(donors.map((donor) => [donorKey(donor.name), donor.name])).values()];
}

function describe(problem: unknown): string {
	return problem instanceof Error ? problem.message : 'Close the app and open it again.';
}

export class ChecksScreen {
	batches = $state.raw<BatchSummary[]>([]);
	choices = $state.raw<CheckChoices | null>(null);
	/** The saved checks with a number, for the note about a check entered twice. */
	savedChecks = $state.raw<SavedCheck[]>([]);
	draft = $state<Draft | null>(null);
	loaded = $state(false);
	busy = $state(false);
	error = $state('');
	saved = $state('');
	/** Date fields left half typed (the value stays empty until the date is whole). */
	halfTyped = $state<Record<string, boolean>>({});
	private nextKey = 0;

	donorNames = $derived(uniqueNames(this.choices?.donors ?? []));

	read = $derived(
		this.draft
			? this.draft.rows.map((row) => readCheckRow(row, this.sameName(row.donor).length))
			: []
	);
	/** The note under each row about a check that may be entered twice (examples D7). */
	repeats = $derived(
		this.draft
			? repeatNotes(
					this.draft.rows.map((row) => rowIdentity(row, this.sameName(row.donor))),
					this.savedChecks,
					this.draft.id
				)
			: []
	);
	/** The line beside Save while a check may be entered twice. */
	repeatWarning = $derived(
		repeatLine(this.repeats.flatMap((note, index) => (note === null ? [] : [index + 1])))
	);
	entries = $derived(this.read.flatMap((row) => (row.kind === 'ok' ? [row.entry] : [])));
	expectedCents = $derived(this.draft ? parseCheckAmount(this.draft.expected) : null);
	/** True while "Deposit on bank statement" holds text that is not an amount. */
	expectedInvalid = $derived(
		this.draft !== null && this.draft.expected.trim() !== '' && this.expectedCents === null
	);
	balance = $derived(
		batchBalance(
			this.expectedCents,
			this.entries.map((entry) => entry.amountCents)
		)
	);
	/** Why Save is disabled, or null when the deposit can be saved. */
	blocker = $derived(
		this.draft
			? saveBlocker({
					depositDate: this.draft.depositDate,
					expected: this.draft.expected,
					rows: this.read
				})
			: null
	);
	canSave = $derived(!this.busy && this.draft !== null && this.blocker === null);
	/** True while Save says "Save anyway". */
	saveAnyway = $derived(this.balance.matches === false || this.repeatWarning !== null);
	saveLabel = $derived(this.saveAnyway ? 'Save anyway' : 'Save checks');
	/** The line beside Save. */
	saveLine = $derived(
		this.blocker ??
			this.repeatWarning ??
			'Checks with one choice are confirmed when saved. "Split…" checks go to Categorize.'
	);

	constructor(private readonly sql: Sql) {}

	/** True for a date field with nothing typed: it then hides the gray date WebKit draws. */
	looksEmpty(field: string, value: string): boolean {
		return value === '' && this.halfTyped[field] !== true;
	}

	/** Notes whether a date field was left half typed (the input's `validity.badInput`). */
	noteHalfTyped(field: string, badInput: boolean) {
		this.halfTyped[field] = badInput;
	}

	private async refresh() {
		[this.batches, this.choices, this.savedChecks] = await Promise.all([
			listBatches(this.sql),
			loadCheckChoices(this.sql),
			loadSavedChecks(this.sql)
		]);
	}

	/** After a change that was saved: a failed read must not say the change failed. */
	private async refreshAfterChange() {
		try {
			await this.refresh();
		} catch {
			this.error = NOT_SHOWN;
		}
	}

	async load() {
		try {
			await this.refresh();
		} catch (problem) {
			this.error = `The checks could not be read. ${describe(problem)}`;
		} finally {
			this.loaded = true;
		}
	}

	// The choice starts empty: the editor makes it for every check (decision D44).
	private blankRow(): Row {
		this.nextKey += 1;
		return {
			key: this.nextKey,
			id: null,
			date: '',
			donor: '',
			donorChoice: '',
			number: '',
			amount: '',
			accountCode: '',
			other: false
		};
	}

	private toRow(entry: CheckEntry): Row {
		this.nextKey += 1;
		return {
			key: this.nextKey,
			id: entry.id,
			donorChoice: entry.donorChoice === null ? '' : String(entry.donorChoice),
			date: entry.dateLocal,
			donor: entry.donorName,
			number: entry.checkNumber ?? '',
			amount: formatCents(entry.amountCents).replace('$', ''),
			accountCode: entry.accountCode,
			// An account with no plain-word choice opens as "Other account…".
			other: opensAsOther(entry.accountCode, this.choices?.uses ?? [])
		};
	}

	/** What the menu "What it was for" shows for a row. */
	useOf(row: Row): string {
		return row.other ? OTHER : row.accountCode;
	}

	pickUse(row: Row, value: string) {
		row.other = value === OTHER;
		row.accountCode = value === OTHER ? '' : value;
	}

	/** The account under the choice: "420 · Contributions- Individuals". */
	accountLine(row: Row): string {
		if (row.accountCode === SPLIT) return 'Saved as "Needs your decision".';
		const use = (this.choices?.uses ?? []).find((entry) => entry.code === row.accountCode);
		return use && !row.other ? `${use.code} · ${use.name}` : '';
	}

	startBatch() {
		this.error = '';
		this.saved = '';
		this.halfTyped = {};
		this.draft = { id: null, depositDate: '', expected: '', rows: [this.blankRow()] };
	}

	async openBatch(id: number) {
		this.halfTyped = {};
		this.error = '';
		this.saved = '';
		try {
			const batch = await loadBatch(this.sql, id);
			if (!batch) return;
			this.draft = {
				id,
				depositDate: batch.depositDate,
				expected:
					batch.expectedCents === null ? '' : formatCents(batch.expectedCents).replace('$', ''),
				rows: batch.entries.map((entry) => this.toRow(entry))
			};
		} catch (problem) {
			this.error = `The deposit could not be opened. ${describe(problem)}`;
		}
	}

	/** Adds a blank row. Its key, or null when no deposit is open. */
	addRow(): number | null {
		if (!this.draft) return null;
		const row = this.blankRow();
		this.draft.rows.push(row);
		return row.key;
	}

	removeRow(key: number) {
		if (!this.draft) return;
		this.draft.rows = this.draft.rows.filter((row) => row.key !== key);
	}

	/** "Cancel": leaves the deposit without saving. */
	cancel() {
		this.draft = null;
	}

	// The donors with the name typed on a row. Two or more: the editor chooses (examples D5).
	sameName(name: string): DonorOption[] {
		const key = donorKey(name);
		return key === ''
			? []
			: (this.choices?.donors ?? []).filter((donor) => donorKey(donor.name) === key);
	}

	/** "Existing donor" or "New donor". Empty while she still has to choose. */
	donorTag(row: Row): string {
		const matches = this.sameName(row.donor);
		if (row.donor.trim() === '' || (matches.length > 1 && row.donorChoice === '')) return '';
		if (row.donorChoice === 'new') return 'New donor';
		const donor = matches.find((entry) => String(entry.id) === row.donorChoice) ?? matches[0];
		return donor ? 'Existing donor' : 'New donor';
	}

	async save() {
		const draft = this.draft;
		if (!draft || !this.canSave) return;
		this.busy = true;
		this.error = '';
		try {
			const entries = this.entries;
			await saveBatch(this.sql, {
				id: draft.id,
				depositDate: draft.depositDate,
				expectedCents: this.expectedCents,
				entries
			});
			void refreshTodo(this.sql);
			const count = entries.length === 1 ? '1 check' : `${entries.length} checks`;
			this.saved = `Saved the deposit of ${formatDate(draft.depositDate)}: ${count}, ${formatCents(this.balance.totalCents)}.`;
			this.draft = null;
			await this.refreshAfterChange();
		} catch (problem) {
			this.error = `The deposit was not saved. ${describe(problem)}`;
		} finally {
			this.busy = false;
		}
	}

	/** Deletes the open deposit. Never throws: the page closes its dialog after it. */
	async remove() {
		const draft = this.draft;
		const id = draft?.id ?? null;
		if (!draft || id === null) return;
		this.busy = true;
		this.error = '';
		try {
			await deleteBatch(this.sql, id);
			void refreshTodo(this.sql);
			this.saved = `Deleted the deposit of ${formatDate(draft.depositDate)}.`;
			this.draft = null;
			await this.refreshAfterChange();
		} catch (problem) {
			this.error = `The deposit was not deleted. ${describe(problem)}`;
		} finally {
			this.busy = false;
		}
	}
}
