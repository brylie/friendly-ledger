// The Home screen's state and actions (docs/screens/home.md, D83): the months of the tax year, the
// steps of one month and "Needs your attention". The page in src/routes/ shows this state. The
// backup folders are read through the function the page passes in, so this module needs no Tauri.
import { reopenMonth } from '#lib/db/close.ts';
import { loadHome, type HomeView } from '#lib/db/home.ts';
import type { Sql } from '#lib/db/sql.ts';
import { backupWarning, type FolderStatus } from '#lib/domain/backups.ts';
import {
	currentMonth,
	monthLine,
	monthState,
	nameOfMonth,
	nextStep,
	STATE_LABELS,
	type MonthFacts,
	type Step,
	type StepKey
} from '#lib/domain/home.ts';
import { NOT_SHOWN } from '#lib/screens/not-shown.ts';

/** Reads the backup folders (D74). */
export type ReadBackups = () => Promise<FolderStatus[]>;

export const routes = {
	import: '/import',
	categorize: '/categorize',
	checks: '/checks',
	close: '/close'
} as const satisfies Record<StepKey, string>;

/** Done, the next step (the button under the list is its action), or a later step. */
export type Progress = 'done' | 'now' | 'later';

/** "October, to do, 12 to categorize": what a screen reader hears for a month. */
export function spoken(month: MonthFacts): string {
	const state = STATE_LABELS[monthState(month)].toLowerCase();
	return [nameOfMonth(month.month), state, monthLine(month)].filter(Boolean).join(', ');
}

export class HomeScreen {
	home = $state.raw<HomeView | null>(null);
	failed = $state(false);
	/** The backup folders (D74). null until read, or when they could not be read. */
	backups = $state.raw<FolderStatus[] | null>(null);
	/** The month the editor chose in the row of months. null: the month she is working on. */
	chosen = $state<number | null>(null);
	/** The message after reopening a month. */
	message = $state<{ text: string; kind: 'ok' | 'error' } | null>(null);
	busy = $state(false);

	working = $derived(this.home ? currentMonth(this.home.months) : null);
	current = $derived(
		this.home?.months.find((month) => month.month === this.chosen) ?? this.working
	);
	next = $derived(this.current ? nextStep(this.current) : null);

	backupHelp = $derived.by(() => (this.backups ? backupWarning(this.backups, this.now()) : null));

	// Exceptions only: what the steps of a month do not cover.
	attention = $derived.by(() => {
		const home = this.home;
		if (!home) return [];
		const { unlinkedSubscriptions, possibleMatches, batchesOff } = home.attention;
		const one = (count: number, single: string, many: string) =>
			`${count} ${count === 1 ? single : many}`;
		return [
			{
				count: possibleMatches,
				title: one(possibleMatches, 'possible duplicate donor', 'possible duplicate donors'),
				text: 'Check whether they are the same person.',
				// Opens the payment whose card asks "Same person" or "New donor".
				route:
					home.attention.matchPaymentId === null
						? routes.categorize
						: (`/categorize?payment=${home.attention.matchPaymentId}` as const),
				action: 'Open payment'
			},
			{
				count: unlinkedSubscriptions,
				title: one(
					unlinkedSubscriptions,
					'PayPal subscription is not linked to a plan',
					'PayPal subscriptions are not linked to a plan'
				),
				text: 'Its payment is confirmed, but two plans share the price. Choose the plan on the payment.',
				route: routes.categorize,
				action: 'Open payments'
			},
			{
				count: batchesOff,
				title: one(
					batchesOff,
					'deposit does not match the bank statement',
					'deposits do not match the bank statement'
				),
				text: 'A missing check or a typing mistake is the usual cause.',
				route: routes.checks,
				action: 'Open checks'
			},
			{
				count: this.backupHelp ? 1 : 0,
				title: 'Backups need a look',
				text: this.backupHelp ?? '',
				// Opens Settings at its Backups section.
				route: '/settings#backups' as const,
				action: 'Open Settings'
			}
		].filter((row) => row.count > 0);
	});

	constructor(
		private readonly sql: Sql,
		private readonly today: () => string,
		private readonly now: () => Date
	) {}

	async load(readBackups: ReadBackups): Promise<void> {
		try {
			this.home = await loadHome(this.sql, this.today());
		} catch {
			this.failed = true;
		}
		this.backups = await readBackups().catch(() => null);
	}

	/** "2026-11": a month of the tax year shown, for the Close month screen's address. */
	monthKey(month: number): string {
		const year = this.home?.year ?? Number(this.today().slice(0, 4));
		return `${year}-${String(month).padStart(2, '0')}`;
	}

	progressOf(step: Step): Progress {
		if (step.done) return 'done';
		return step.key === this.next?.key ? 'now' : 'later';
	}

	async reopen(month: number): Promise<void> {
		if (!this.home) return;
		this.busy = true;
		this.message = null;
		try {
			await reopenMonth(this.sql, this.home.year, month);
		} catch {
			this.message = {
				text: 'The month could not be reopened. Nothing was changed.',
				kind: 'error'
			};
			this.busy = false;
			return;
		}
		const text = `${nameOfMonth(month)} is open again.`;
		try {
			this.home = await loadHome(this.sql, this.today());
			this.chosen = month;
			this.message = { text, kind: 'ok' };
		} catch {
			this.message = { text: `${text} ${NOT_SHOWN}`, kind: 'error' };
		}
		this.busy = false;
	}
}
