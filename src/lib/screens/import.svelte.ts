// The Import a PayPal file screen's state and actions (docs/screens/import.md, D83). The page in
// src/routes/import/ shows this state. Reading the chosen file and the backup before an import
// go through functions the page passes in, so this module needs no Tauri. The undo question is a
// dialog, so it stays in the page.
import {
	listImports,
	prepareImport,
	saveImport,
	undoImport,
	type ImportSummary
} from '#lib/db/import.ts';
import type { Sql } from '#lib/db/sql.ts';
import { formatDate, type ImportPlan } from '#lib/domain/import-plan.ts';
import { refreshTodo } from '#lib/todo.svelte.ts';

// Nothing is saved until "Import".
export type Step =
	| { name: 'choose' }
	| { name: 'not-a-statement' }
	| { name: 'missing-columns'; columns: string[] }
	| { name: 'preview'; fileName: string; plan: ImportPlan }
	| { name: 'done'; batchId: number; count: number; needsDecision: number };

/** Which of the three preview counts has its rows listed. */
export type Shown = 'new' | 'duplicates' | 'not-money-in';

export const steps = ['Choose file', 'Check columns', 'Preview', 'Import'];

export function plural(count: number, one: string, many: string): string {
	return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

export function alsoInFileLine(
	donors: number,
	possibleMatches: number,
	subscriptions: number
): string {
	const parts: string[] = [];
	if (donors > 0) {
		const match =
			possibleMatches > 0
				? ` (${plural(possibleMatches, 'possible match', 'possible matches')})`
				: '';
		parts.push(`${plural(donors, 'new donor', 'new donors')}${match}`);
	}
	if (subscriptions > 0) {
		parts.push(plural(subscriptions, 'new PayPal subscription', 'new PayPal subscriptions'));
	}
	if (parts.length === 0) return '';
	const lookUp = subscriptions > 0 ? ' You look each subscription up in PayPal once.' : '';
	return `Also in this file: ${parts.join(', and ')}.${lookUp}`;
}

export function total(entries: readonly { count: number }[]): number {
	return entries.reduce((sum, entry) => sum + entry.count, 0);
}

export function range(from: string | null, to: string | null): string {
	return from && to ? `${formatDate(from)} to ${formatDate(to)}` : '';
}

export function otherCurrency(plan: ImportPlan): number {
	return plan.payments.filter(
		// A refund has its own reason, so it is not counted.
		(planned) => planned.payment.grossCents > 0 && planned.payment.currency !== 'USD'
	).length;
}

export function noId(plan: ImportPlan): number {
	return plan.payments.filter(({ payment }) => payment.transactionId === null).length;
}

export function taxYears(plan: ImportPlan): string {
	const years = plan.payments
		.map(({ payment }) => payment.taxYear)
		.filter((year, index, all) => all.indexOf(year) === index);
	years.sort((a, b) => a - b);
	return years.join(' and ');
}

export class ImportScreen {
	step = $state.raw<Step>({ name: 'choose' });
	history = $state.raw<ImportSummary[]>([]);
	historyLoaded = $state(false);
	/** The earlier imports could not be read: the list says so instead of "No imports yet". */
	historyFailed = $state(false);
	busy = $state(false);
	error = $state('');
	message = $state('');
	shown = $state<Shown | null>(null);

	stepNumber = $derived(
		{ choose: 1, 'not-a-statement': 2, 'missing-columns': 2, preview: 3, done: 4 }[this.step.name]
	);

	/** The history entry of the import just done, for "Undo this import". */
	doneEntry = $derived.by(() => {
		const step = this.step;
		return step.name === 'done'
			? this.history.find((entry) => entry.id === step.batchId)
			: undefined;
	});

	constructor(private readonly sql: Sql) {}

	async refreshHistory(): Promise<void> {
		try {
			this.history = await listImports(this.sql);
			this.historyFailed = false;
		} catch {
			this.historyFailed = true;
		} finally {
			this.historyLoaded = true;
		}
	}

	/** Reads the chosen file with `read` and shows what an import would do. Saves nothing. */
	async chooseFile(fileName: string, read: () => Promise<string>): Promise<void> {
		this.busy = true;
		this.error = '';
		this.message = '';
		try {
			const prepared = await prepareImport(this.sql, await read());
			this.shown = null;
			if (prepared.ok) this.step = { name: 'preview', fileName, plan: prepared.plan };
			else if (prepared.looksLikeStatement) {
				this.step = { name: 'missing-columns', columns: prepared.missingColumns };
			} else this.step = { name: 'not-a-statement' };
		} catch {
			this.error = 'The file could not be read. Nothing was saved.';
		} finally {
			this.busy = false;
		}
	}

	/** Saves the previewed payments. `backUp` copies the records first (D74). */
	async runImport(fileName: string, plan: ImportPlan, backUp: () => Promise<void>): Promise<void> {
		this.busy = true;
		this.error = '';
		try {
			// A copy of the records before the import (D74). A failed copy does not stop the
			// import: Home shows it.
			await backUp().catch(() => null);
			const batchId = await saveImport(this.sql, fileName, plan);
			this.step = {
				name: 'done',
				batchId,
				count: plan.payments.length,
				needsDecision: total(plan.summary.needsDecision)
			};
			await Promise.all([this.refreshHistory(), refreshTodo(this.sql)]);
		} catch {
			this.error =
				'The import did not finish. Nothing was saved. Try again, and if it happens again, restart the app.';
		} finally {
			this.busy = false;
		}
	}

	/** Takes a whole import back, after the editor confirmed it in the page's dialog. */
	async undo(target: ImportSummary): Promise<void> {
		this.busy = true;
		this.error = '';
		try {
			await undoImport(this.sql, target.id);
			this.message = `The import of ${target.fileName} was undone.`;
			this.step = { name: 'choose' };
			await Promise.all([this.refreshHistory(), refreshTodo(this.sql)]);
		} catch {
			this.error = 'The import could not be undone. Nothing was changed.';
		} finally {
			this.busy = false;
		}
	}

	toggle = (list: Shown): void => {
		this.shown = this.shown === list ? null : list;
	};
}
