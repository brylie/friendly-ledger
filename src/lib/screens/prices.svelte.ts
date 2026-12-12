// The Price list screen's state and actions (docs/screens/price-list.md, D83). The page in
// src/routes/settings/prices/ shows this state.
import {
	loadPriceList,
	DESCRIPTION_NEEDED,
	Refused,
	SavedNotApplied,
	savePlanLetterDescription,
	savePlanPrice,
	savePlanShortName,
	type PriceList,
	type PriceRow
} from '#lib/db/reference.ts';
import type { Sql } from '#lib/db/sql.ts';
import { formatCents } from '#lib/domain/money.ts';
import {
	letterBadge,
	parseDay,
	PAST_CHANGE_NOTE,
	statesValue,
	type PricePart
} from '#lib/domain/prices.ts';
import { NOT_SHOWN } from '#lib/screens/not-shown.ts';

/** A text field. Its value goes back to what it was when a change is refused. */
export interface Field {
	value: string;
}

export const groups = [
	{ kind: 'subscription', title: 'Subscriptions' },
	{ kind: 'recurring_donation', title: 'Monthly donations' }
];

export const parts: { part: PricePart; label: string }[] = [
	{ part: 'price', label: 'Price' },
	{ part: 'value', label: 'Value' },
	{ part: 'contribution', label: 'Contribution' }
];

/** The amount a field shows. Empty for a plan with no price yet. */
export function shown(row: PriceRow, part: PricePart): string {
	if (row.priceCents === null) return '';
	const value = row.valueCents ?? 0;
	const cents = { price: row.priceCents, value, contribution: row.priceCents - value };
	return formatCents(cents[part]);
}

export function badge(row: PriceRow): string {
	if (row.priceCents === null) return 'No price yet';
	return letterBadge({ priceCents: row.priceCents, valueCents: row.valueCents ?? 0 });
}

export class PricesScreen {
	list = $state.raw<PriceList | null>(null);
	failed = $state(false);
	/** What the last change did, shown under the row that was changed. */
	saved = $state<{ planId: number; ok: boolean; text: string } | null>(null);
	/** The plan that was refused because the words for the letter are missing. */
	asked = $state<number | null>(null);
	/** Shown under "Changes start on" when the field holds no real day. */
	dayRefused = $state(false);

	/**
	 * @param today Today on this Mac, YYYY-MM-DD. "Changes start on" starts here
	 *   (docs/decisions/D73.md).
	 */
	constructor(
		private readonly sql: Sql,
		private readonly today: () => string
	) {}

	async load(): Promise<void> {
		try {
			this.list = await loadPriceList(this.sql, this.today());
		} catch {
			this.failed = true;
		}
	}

	/**
	 * Runs one change of a row and says under that row what happened. A change that is refused
	 * puts the field back to what it was.
	 */
	private async change(
		row: PriceRow,
		field: Field,
		before: string,
		action: (input: string) => Promise<string>
	) {
		if (!this.list || field.value.trim() === before) return;
		const { planId } = row;
		let saved: { ok: boolean; text: string };
		try {
			saved = { ok: true, text: await action(field.value) };
		} catch (error) {
			if (!(error instanceof SavedNotApplied)) {
				field.value = before;
				const why = error instanceof Refused ? error.message : 'The change could not be saved.';
				// Show the field for the letter, so she can fill it in and try again.
				if (why === DESCRIPTION_NEEDED) this.asked = planId;
				this.saved = { planId, ok: false, text: `${why} Nothing was changed.` };
				return;
			}
			saved = { ok: false, text: error.message };
		}
		try {
			this.list = await loadPriceList(this.sql, this.list.date);
			this.saved = { planId, ...saved };
		} catch {
			this.saved = { planId, ok: false, text: `${saved.text} ${NOT_SHOWN}` };
		}
	}

	/** Shows the prices on another day. A change then starts on that day. */
	async chooseDay(field: Field) {
		const day = parseDay(field.value);
		this.dayRefused = day === null;
		if (day === null || !this.list) return;
		this.saved = null;
		this.asked = null;
		try {
			this.list = await loadPriceList(this.sql, day);
		} catch {
			this.failed = true;
		}
	}

	savePart(row: PriceRow, part: PricePart, field: Field): Promise<void> {
		const day = this.list?.date ?? this.today();
		return this.change(row, field, shown(row, part), async (input) => {
			const text = await savePlanPrice(this.sql, row.planId, day, { part, input });
			// The amounts are saved, so the row itself now says whether it needs the words.
			if (this.asked === row.planId) this.asked = null;
			return day < this.today() ? `${text} ${PAST_CHANGE_NOTE}` : text;
		});
	}

	saveShortName(row: PriceRow, field: Field): Promise<void> {
		return this.change(row, field, row.shortName, async (input) => {
			await savePlanShortName(this.sql, row.planId, input);
			return `Saved. The plan is now shown as "${input.trim()}".`;
		});
	}

	saveDescription(row: PriceRow, field: Field): Promise<void> {
		const day = this.list?.date ?? this.today();
		return this.change(row, field, row.letterDescription ?? '', async (input) => {
			await savePlanLetterDescription(this.sql, row.planId, day, input);
			const words = input.trim();
			// The words are quoted, so she can check the sentence where she typed it.
			return words === '' ? 'Saved.' : `Saved. The letter will say: you received ${words}.`;
		});
	}

	/**
	 * Only a plan whose letter states a value needs the words: one with a value and a
	 * contribution. So does a plan that was just refused for them.
	 */
	showsDescription(row: PriceRow): boolean {
		if (this.asked === row.planId) return true;
		return (
			row.priceCents !== null &&
			statesValue({ priceCents: row.priceCents, valueCents: row.valueCents ?? 0 })
		);
	}
}
