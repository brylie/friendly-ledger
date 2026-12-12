// The Price list screen's state and actions against a real SQLite database
// (docs/screens/price-list.md). The plans and prices are the seeded ones; nothing personal.

import { beforeEach, describe, expect, it } from 'vitest';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import type { PriceRow } from '#lib/db/reference.ts';
import type { Param } from '#lib/db/sql.ts';
import { PAST_CHANGE_NOTE } from '#lib/domain/prices.ts';
import { badge, PricesScreen, shown } from './prices.svelte.ts';

let sql: TestSql;
let screen: PricesScreen;

beforeEach(async () => {
	sql = createTestSql();
	screen = new PricesScreen(sql, () => '2026-12-12');
	await screen.load();
});

function row(shortName: string): PriceRow {
	const found = screen.list?.prices.find((entry) => entry.shortName === shortName);
	if (!found) throw new Error(`${shortName} missing`);
	return found;
}

describe('PricesScreen', () => {
	it('loads the prices on today, with the amounts and badges', () => {
		expect(screen.failed).toBe(false);
		expect(screen.list?.date).toBe('2026-12-12');
		const patron = row('Patron print subscription');
		expect(shown(patron, 'price')).toBe('$90.00');
		expect(shown(patron, 'value')).toBe('$45.00');
		expect(shown(patron, 'contribution')).toBe('$45.00');
		expect(badge(patron)).toBe('States value');
		expect(screen.showsDescription(patron)).toBe(true);
		const basic = row('Basic print subscription');
		expect(badge(basic)).toBe('No letter');
		expect(screen.showsDescription(basic)).toBe(false);
	});

	it('saves a price and says what it means under the row', async () => {
		const patron = row('Patron print subscription');
		await screen.savePart(patron, 'price', { value: '100' });
		expect(screen.saved).toEqual({
			planId: patron.planId,
			ok: true,
			text: 'Saved. Value $50.00, contribution $50.00 (still half and half).'
		});
		expect(shown(row('Patron print subscription'), 'price')).toBe('$100.00');
	});

	it('does nothing when the amount did not change', async () => {
		const patron = row('Patron print subscription');
		await screen.savePart(patron, 'price', { value: ' $90.00 ' });
		expect(screen.saved).toBeNull();
	});

	it('adds the note for a change that starts before today', async () => {
		await screen.chooseDay({ value: '2026-06-01' });
		expect(screen.list?.date).toBe('2026-06-01');
		const patron = row('Patron print subscription');
		await screen.savePart(patron, 'price', { value: '100' });
		expect(screen.saved?.text).toBe(
			`Saved. Value $50.00, contribution $50.00 (still half and half). ${PAST_CHANGE_NOTE}`
		);
	});

	it('refuses a day that is not real and keeps the list', async () => {
		await screen.chooseDay({ value: '1999-02-30' });
		expect(screen.dayRefused).toBe(true);
		expect(screen.list?.date).toBe('2026-12-12');
		await screen.chooseDay({ value: '2026-12-01' });
		expect(screen.dayRefused).toBe(false);
		expect(screen.list?.date).toBe('2026-12-01');
	});

	it('puts a refused amount back and says why', async () => {
		const patron = row('Patron print subscription');
		const field = { value: 'ninety' };
		await screen.savePart(patron, 'price', field);
		expect(field.value).toBe('$90.00');
		expect(screen.saved).toEqual({
			planId: patron.planId,
			ok: false,
			text: 'The price must be an amount, for example 45.00. Nothing was changed.'
		});
	});

	it('asks for the words for the letter, then hides the question once the amounts are saved', async () => {
		const monthly = row('Monthly $15 contribution');
		expect(screen.showsDescription(monthly)).toBe(false);
		const field = { value: '5' };
		await screen.savePart(monthly, 'value', field);
		expect(field.value).toBe('$0.00');
		expect(screen.asked).toBe(monthly.planId);
		expect(screen.showsDescription(monthly)).toBe(true);
		expect(screen.saved?.text).toBe(
			'Add what the subscriber receives, for the letter. Nothing was changed.'
		);

		await screen.saveDescription(monthly, { value: ' an example newsletter ' });
		expect(screen.saved?.text).toBe(
			'Saved. The letter will say: you received an example newsletter.'
		);
		expect(screen.asked).toBe(monthly.planId);

		await screen.savePart(row('Monthly $15 contribution'), 'value', { value: '5' });
		expect(screen.saved?.ok).toBe(true);
		expect(screen.asked).toBeNull();
	});

	it('keeps a saved price when the open payments could not be updated', async () => {
		const select = sql.select.bind(sql);
		// Fails only the step that suggests again for the open payments.
		sql.select = <T>(query: string, params?: Param[]) =>
			query.includes("allocations.source IN ('user', 'imported')")
				? Promise.reject(new Error('disk busy'))
				: select<T>(query, params);
		const patron = row('Patron print subscription');
		const field = { value: '100' };
		await screen.savePart(patron, 'price', field);
		expect(field.value).toBe('100');
		expect(screen.saved).toEqual({
			planId: patron.planId,
			ok: false,
			text: 'The change was saved, but the payments you have not confirmed could not be updated. Close the app, open it again and save this value once more.'
		});
		expect(shown(row('Patron print subscription'), 'price')).toBe('$100.00');
	});

	it('saves a short name', async () => {
		const basic = row('Basic print subscription');
		await screen.saveShortName(basic, { value: 'Example print subscription ' });
		expect(screen.saved).toEqual({
			planId: basic.planId,
			ok: true,
			text: 'Saved. The plan is now shown as "Example print subscription".'
		});
	});

	it('says when a change could not be saved', async () => {
		const basic = row('Basic print subscription');
		sql.transaction = () => Promise.reject(new Error('disk busy'));
		const field = { value: 'Example name' };
		await screen.saveShortName(basic, field);
		expect(field.value).toBe('Basic print subscription');
		expect(screen.saved?.text).toBe('The change could not be saved. Nothing was changed.');
	});

	it('marks the screen as failed when the database cannot be read', async () => {
		sql.select = () => Promise.reject(new Error('disk busy'));
		const broken = new PricesScreen(sql, () => '2026-12-12');
		await broken.load();
		expect(broken.failed).toBe(true);
		expect(broken.list).toBeNull();
	});
});
