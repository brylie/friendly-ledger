// The Categorize payments screen's state and actions (docs/screens/categorize.md, D83). The page
// in src/routes/categorize/ shows this state and calls the actions. Focus and dialogs stay there.
import { untrack } from 'svelte';
import {
	answerPossibleMatch,
	changeDonor,
	confirmPayments,
	listDonors,
	markNotIncome,
	restorePayment,
	undoConfirm,
	type ConfirmUndo,
	type DonorChoice
} from '#lib/db/categorize.ts';
import {
	listMonths,
	listPayments,
	loadChoices,
	monthOfPayment,
	type Choices,
	type MonthSummary,
	type PaymentLine,
	type PaymentView
} from '#lib/db/categorize-read.ts';
import { loadHome } from '#lib/db/home.ts';
import type { Sql } from '#lib/db/sql.ts';
import { refreshTodo, todo } from '#lib/todo.svelte.ts';
import { monthName } from '#lib/domain/import-plan.ts';
import { formatCents } from '#lib/domain/money.ts';
import { nextStep } from '#lib/domain/home.ts';
import { queueOrder, similarKey } from '#lib/domain/suggestions.ts';
import { currentOf, emptyHistory, step, visit, type History } from '#lib/domain/history.ts';
import { NOT_SHOWN } from '#lib/screens/not-shown.ts';

// docs/screens/categorize.md: one payment at a time, as a question with answers, and bulk
// confirm for similar payments.
export type Filter = 'todo' | 'needs_decision' | 'confirmed' | 'excluded' | 'all';

export const filters: { value: Filter; label: string }[] = [
	{ value: 'todo', label: 'To do' },
	{ value: 'needs_decision', label: 'Needs your decision' },
	{ value: 'confirmed', label: 'Confirmed' },
	{ value: 'excluded', label: 'Not income' },
	{ value: 'all', label: 'All' }
];

export const key = (month: Pick<MonthSummary, 'year' | 'month'>) =>
	`${month.year}-${String(month.month).padStart(2, '0')}`;

/**
 * What a month button says about the month it goes to: "Sep", or "Jan 2027" when the year is
 * not the year shown, and "September 2026" for a screen reader.
 */
export function monthButton(
	target: Pick<MonthSummary, 'year' | 'month'>,
	shownYear: number
): { short: string; full: string } {
	const name = monthName(key(target));
	const short = name.slice(0, 3);
	return {
		short: target.year === shownYear ? short : `${short} ${target.year}`,
		full: `${name} ${target.year}`
	};
}

function matches(payment: PaymentView, wanted: Filter): boolean {
	if (wanted === 'all') return true;
	if (wanted === 'todo')
		return payment.status === 'suggested' || payment.status === 'needs_decision';
	return payment.status === wanted;
}

export function plural(count: number, one: string, many: string): string {
	return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

function today(): string {
	const now = new Date();
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export class CategorizeScreen {
	loaded = $state(false);
	months = $state<MonthSummary[]>([]);
	choices = $state<Choices | null>(null);
	monthKey = $state('');
	filter = $state<Filter>('todo');
	view = $state<'one' | 'table'>('one');
	/** Payments ticked in the Table view. They always share one suggestion reason. */
	ticked = $state<number[]>([]);
	payments = $state<PaymentView[]>([]);
	currentId = $state<number | null>(null);
	/** The payments seen in this month and filter, for "‹ Back" and "Forward ›". */
	history = $state.raw<History>(emptyHistory);
	/** True while the payment shown was opened with Back or Forward: it stays, even outside the filter. */
	pinned = $state(false);
	busy = $state(false);
	error = $state('');
	saved = $state<{ text: string; undo: ConfirmUndo[] } | null>(null);
	similar = $state<PaymentView[]>([]);
	picked = $state<number[]>([]);
	donors = $state<DonorChoice[]>([]);
	/** A donor ID as text, or "new". */
	donorPick = $state('');
	/** The payment the donor dialog is about. Not `current`, which can change. */
	donorTarget = $state<PaymentView | null>(null);
	/** The step after categorizing, for a month with nothing left to do. */
	afterMonth = $state<{ key: 'import' | 'categorize' | 'close'; label: string } | null>(null);

	month = $derived(this.months.find((entry) => key(entry) === this.monthKey) ?? null);
	monthLabel = $derived(this.month ? `${monthName(this.monthKey)} ${this.month.year}` : '');
	monthIndex = $derived(this.months.findIndex((entry) => key(entry) === this.monthKey));
	/** The months the arrows go to, or null at either end. */
	previousMonth = $derived(this.neighbour(-1));
	nextMonth = $derived(this.neighbour(1));
	/** The share of the month's payments that are done, from 0 to 100. */
	progress = $derived(
		this.month && this.month.total > 0
			? Math.round(((this.month.total - this.month.todo) * 100) / this.month.total)
			: 0
	);

	private neighbour(step: -1 | 1): { short: string; full: string } | null {
		const target = this.months[this.monthIndex + step];
		return this.monthIndex < 0 || !target || !this.month
			? null
			: monthButton(target, this.month.year);
	}

	/** The next open month with payments to do, for a month that is finished. */
	monthWithWork = $derived(
		this.months.find((entry) => !entry.closed && entry.todo > 0 && key(entry) !== this.monthKey) ??
			null
	);

	queue = $derived(queueOrder(this.payments.filter((payment) => matches(payment, this.filter))));
	position = $derived(this.queue.findIndex((payment) => payment.id === this.currentId));
	current = $derived(
		this.queue[this.position] ??
			(this.pinned
				? (this.payments.find((payment) => payment.id === this.currentId) ?? null)
				: null)
	);

	closedText = $derived(
		this.month?.closed
			? `${monthName(this.monthKey)} is closed. Reopen it from Home to change a payment.`
			: null
	);
	// A payment in a sent letter never changes (D76).
	readOnly = $derived(
		this.closedText ??
			(this.current?.inSentLetter ? 'This payment is in a letter that was sent.' : null)
	);

	/** The count beside the month: "12 to do", or what the filter shows. */
	countText = $derived.by(() => {
		const count = this.queue.length;
		// Payments to do in every open month: the number on the sidebar.
		const allTodo = todo.count;
		const texts: Record<Filter, string> = {
			todo:
				allTodo === (this.month?.todo ?? 0)
					? `${allTodo} to do`
					: `${this.month?.todo ?? 0} to do · ${allTodo} in all months`,
			needs_decision: `${count} ${count === 1 ? 'needs' : 'need'} your decision`,
			confirmed: `${count} confirmed`,
			excluded: `${count} not income`,
			all: plural(count, 'payment', 'payments')
		};
		return texts[this.filter];
	});
	filterLabel = $derived(filters.find((option) => option.value === this.filter)?.label ?? '');

	tickedKey = $derived.by(() => {
		const first = this.payments.find((payment) => this.ticked.includes(payment.id));
		return first ? similarKey(first) : null;
	});

	/**
	 * @param sql The database.
	 * @param afterRun Called after every change, saved or not. The page moves focus there.
	 */
	constructor(sql: Sql, afterRun: () => Promise<void> = () => Promise.resolve()) {
		this.sql = sql;
		this.afterRun = afterRun;
	}

	private readonly sql: Sql;
	private readonly afterRun: () => Promise<void>;

	/**
	 * Every payment shown in the one-at-a-time view is remembered for Back and Forward. The page
	 * calls this in an `$effect`, so it runs whenever the payment shown or the view changes.
	 */
	remember() {
		const shown = this.current?.id;
		if (shown === undefined || this.view !== 'one') return;
		this.history = visit(
			untrack(() => this.history),
			shown
		);
	}

	/** What Home names as the next step of a month, when Home shows that month's year. */
	async stepAfter(target: MonthSummary) {
		const home = await loadHome(this.sql, today());
		const facts = home.months.find((entry) => entry.month === target.month);
		return home.year === target.year && facts ? nextStep(facts) : null;
	}

	/** Loads the month again and stays at the same place in the queue. */
	async reload(stayAt = Math.max(this.position, 0)) {
		// The sidebar count is read with the month, so both change at the same moment.
		[this.months] = await Promise.all([listMonths(this.sql), refreshTodo(this.sql)]);
		const target = this.months.find((entry) => key(entry) === this.monthKey);
		this.payments = target ? await listPayments(this.sql, target.year, target.month) : [];
		this.afterMonth = target?.todo === 0 ? await this.stepAfter(target) : null;
		this.ticked = this.ticked.filter((id) =>
			this.payments.some((payment) => payment.id === id && payment.status === 'suggested')
		);
		const next = queueOrder(this.payments.filter((payment) => matches(payment, this.filter)));
		const keep =
			next.find((payment) => payment.id === this.currentId) ??
			(this.pinned ? this.payments.find((payment) => payment.id === this.currentId) : undefined);
		this.currentId = (keep ?? next[Math.min(stayAt, next.length - 1)])?.id ?? null;
	}

	/** Runs one change, then shows the month as it is now. */
	async run(change: () => Promise<void>, stayAt?: number) {
		this.busy = true;
		this.error = '';
		let saved = false;
		try {
			await change();
			saved = true;
			await this.reload(stayAt);
		} catch (cause) {
			// Messages written for the editor (closed month, lines that do not add up) are shown.
			const reason =
				cause instanceof Error && cause.message.endsWith('.') ? ` ${cause.message}` : '';
			this.error = saved
				? `Saved. ${NOT_SHOWN}`
				: `This could not be saved. Nothing was changed.${reason}`;
		} finally {
			this.busy = false;
		}
		await this.afterRun();
	}

	/** Opens the screen. With a payment ID, it opens that payment in its month, whatever the filter shows. */
	async load(paymentId = 0) {
		try {
			[this.months, this.choices] = await Promise.all([
				listMonths(this.sql),
				loadChoices(this.sql)
			]);
			// The earliest open month that has payments to do, or else the latest month.
			const first =
				this.months.find((entry) => !entry.closed && entry.todo > 0) ?? this.months.at(-1);
			this.monthKey = first ? key(first) : '';
			const target = paymentId > 0 ? await monthOfPayment(this.sql, paymentId) : null;
			if (target) {
				this.monthKey = key(target);
				this.currentId = paymentId;
				this.pinned = true;
			}
			await this.reload(0);
		} catch {
			this.error = 'The payments could not be read.';
		} finally {
			this.loaded = true;
		}
	}

	goMonth(step: number) {
		const target = this.months[this.monthIndex + step];
		if (!target) return Promise.resolve();
		this.monthKey = key(target);
		return this.changeView();
	}

	/** Why a row of the table cannot be ticked, or null when it can. */
	untickable(payment: PaymentView): string | null {
		if (this.closedText !== null) return 'the month is closed';
		if (payment.inSentLetter) return 'it is in a letter that was sent';
		if (payment.status !== 'suggested') return 'only suggested payments can be confirmed together';
		if (this.tickedKey !== null && similarKey(payment) !== this.tickedKey)
			return 'it has another reason than the ticked payments';
		return null;
	}

	openRow(payment: PaymentView) {
		this.currentId = payment.id;
		this.pinned = false;
		this.view = 'one';
		this.saved = null;
		this.similar = [];
	}

	reviewTicked() {
		this.similar = this.payments.filter((payment) => this.ticked.includes(payment.id));
		this.openBulk();
	}

	async changeView() {
		this.saved = null;
		this.similar = [];
		this.ticked = [];
		this.currentId = null;
		this.history = emptyHistory;
		this.pinned = false;
		await this.run(() => Promise.resolve(), 0);
	}

	move(by: number) {
		const next = this.queue[this.position + by];
		if (next) this.currentId = next.id;
		this.pinned = false;
		this.saved = null;
		this.similar = [];
	}

	/** "‹ Back" or "Forward ›": the payment seen before or after, whatever its status now. */
	goHistory(by: -1 | 1) {
		this.history = step(this.history, by);
		this.currentId = currentOf(this.history);
		this.pinned = true;
		this.saved = null;
		this.similar = [];
		this.error = '';
	}

	confirm(payment: PaymentView, lines: PaymentLine[], linkPlanId: number | null) {
		const wasSuggested = payment.status === 'suggested';
		const group = similarKey(payment);
		return this.run(async () => {
			const undo = await confirmPayments(this.sql, [{ paymentId: payment.id, lines, linkPlanId }]);
			// Saved: the screen goes on to the next payment to do. On a failure the payment stays.
			this.pinned = false;
			this.saved = { text: 'Saved.', undo };
			// Offered only for an unchanged suggestion: the others get their own suggested lines.
			const unchanged = wasSuggested && lines.every((line) => line.source !== 'user');
			this.similar = unchanged
				? this.payments.filter(
						(other) =>
							other.id !== payment.id && other.status === 'suggested' && similarKey(other) === group
					)
				: [];
		});
	}

	undoSaved() {
		const undo = this.saved?.undo ?? [];
		return this.run(async () => {
			await undoConfirm(this.sql, undo);
			this.saved = null;
			this.similar = [];
			this.currentId = undo[0]?.paymentId ?? this.currentId;
		});
	}

	/** Ticks every similar payment, before the page opens the "Confirm similar payments" dialog. */
	openBulk() {
		this.picked = this.similar.map((payment) => payment.id);
	}

	confirmBulk() {
		const chosen = this.similar.filter((payment) => this.picked.includes(payment.id));
		return this.run(async () => {
			const undo = await confirmPayments(
				this.sql,
				chosen.map((payment) => ({
					paymentId: payment.id,
					lines: payment.lines,
					linkPlanId: payment.suggestedPlanId
				}))
			);
			this.saved = { text: `${plural(undo.length, 'payment', 'payments')} confirmed.`, undo };
			this.similar = [];
			this.ticked = [];
		});
	}

	change(action: (paymentId: number) => Promise<void>, paymentId: number) {
		this.saved = null;
		this.similar = [];
		return this.run(() => action(paymentId));
	}

	markNotIncome(payment: PaymentView) {
		return this.change((id) => markNotIncome(this.sql, id), payment.id);
	}

	restore(payment: PaymentView) {
		return this.change((id) => restorePayment(this.sql, id), payment.id);
	}

	answerMatch(payment: PaymentView, samePerson: boolean) {
		return this.change(
			(id) => answerPossibleMatch(this.sql, id, samePerson),
			payment.donor?.id ?? 0
		);
	}

	/** Loads the donors for the "Change the donor" dialog. True when the page can open it. */
	async openDonor(payment: PaymentView): Promise<boolean> {
		// Busy while the donors load, so the queue cannot move to another payment meanwhile.
		this.busy = true;
		try {
			this.donors = await listDonors(this.sql);
			this.donorTarget = payment;
			this.donorPick = String(payment.donor?.id ?? '');
			return true;
		} catch {
			this.error = 'The donors could not be read.';
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** Saves the donor picked in the dialog, if it is another one. */
	async saveDonor(payment: PaymentView) {
		const target = this.donorPick === 'new' ? 'new' : Number(this.donorPick);
		if (this.donorPick === String(payment.donor?.id ?? '')) return;
		await this.change((id) => changeDonor(this.sql, id, target), payment.id);
	}
}

/** The accounts and amounts of a payment, as "4010 $30.00 + 4200 $5.00". */
export function splitText(payment: PaymentView): string {
	return payment.lines
		.map((line) => `${line.accountCode} ${formatCents(line.amountCents)}`)
		.join(' + ');
}
