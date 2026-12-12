// What the Home screen reads (docs/screens/home.md): the twelve months of the tax year and
// the exceptions under "Needs your attention".

import type { MonthFacts } from '#lib/domain/home.ts';
import type { Sql } from './sql.ts';

export interface Attention {
	/**
	 * Subscription IDs with a confirmed payment in an open month and still no plan: confirming
	 * could not link them, because two plans share the price.
	 */
	unlinkedSubscriptions: number;
	/** New donors with the same name as another donor, not answered yet. */
	possibleMatches: number;
	/**
	 * The earliest payment of a donor with a possible match that is not answered: the one
	 * "Open payment" opens. null when there is none.
	 */
	matchPaymentId: number | null;
	/** Saved deposit batches whose checks do not add up to the bank statement. */
	batchesOff: number;
}

export interface HomeView {
	year: number;
	months: MonthFacts[];
	attention: Attention;
}

/**
 * The tax year to show: the year of the earliest open month that holds payments, which is
 * where the editor is working. This year when there is no such month.
 */
async function loadYear(sql: Sql, today: string): Promise<number> {
	const [row] = await sql.select<{ year: number | null }>(
		`SELECT MIN(months.year) AS year FROM months
		 WHERE months.status = 'open'
		   AND EXISTS (SELECT 1 FROM payments WHERE payments.month_id = months.id)`
	);
	return row?.year ?? Number(today.slice(0, 4));
}

async function loadMonths(sql: Sql, year: number): Promise<MonthFacts[]> {
	const stored = await sql.select<{
		month: number;
		status: string;
		paypal: number;
		todo: number;
		done: number;
	}>(
		`SELECT months.month, months.status,
		        COALESCE(SUM(payments.source = 'paypal'), 0) AS paypal,
		        COALESCE(SUM(payments.status IN ('suggested', 'needs_decision')), 0) AS todo,
		        COALESCE(SUM(payments.status IN ('confirmed', 'excluded')), 0) AS done
		 FROM months LEFT JOIN payments ON payments.month_id = months.id
		 WHERE months.year = ? GROUP BY months.id`,
		[year]
	);
	const batches = await sql.select<{ month: number; batches: number }>(
		`SELECT CAST(substr(deposit_date, 6, 2) AS INTEGER) AS month, COUNT(*) AS batches
		 FROM check_batches WHERE status = 'saved' AND substr(deposit_date, 1, 4) = ?
		 GROUP BY month`,
		[String(year)]
	);
	return Array.from({ length: 12 }, (_, index): MonthFacts => {
		const month = index + 1;
		const row = stored.find((entry) => entry.month === month);
		return {
			month,
			closed: row?.status === 'closed',
			paypalPayments: row?.paypal ?? 0,
			toCategorize: row?.todo ?? 0,
			done: row?.done ?? 0,
			checkBatches: batches.find((entry) => entry.month === month)?.batches ?? 0
		};
	});
}

const OPEN_CONFIRMED = `payments.status = 'confirmed'
	AND COALESCE((SELECT status FROM months WHERE months.id = payments.month_id), 'open') = 'open'`;

async function loadAttention(sql: Sql): Promise<Attention> {
	const [row] = await sql.select<Attention>(
		`SELECT
		   (SELECT COUNT(DISTINCT payments.reference_txn_id) FROM payments
		    WHERE ${OPEN_CONFIRMED} AND payments.reference_txn_id LIKE 'I-%'
		      AND NOT EXISTS (SELECT 1 FROM subscriptions
		                      WHERE subscription_id = payments.reference_txn_id)
		   ) AS unlinkedSubscriptions,
		   (SELECT COUNT(*) FROM donors
		    WHERE possible_match_donor_id IS NOT NULL AND merged_into_id IS NULL
		   ) AS possibleMatches,
		   (SELECT payments.id FROM payments
		    JOIN donors ON donors.id = payments.donor_id
		    WHERE donors.possible_match_donor_id IS NOT NULL AND donors.merged_into_id IS NULL
		    ORDER BY payments.date_local, payments.time_local, payments.id LIMIT 1
		   ) AS matchPaymentId,
		   (SELECT COUNT(*) FROM check_batches
		    -- A deposit without a bank statement amount is not compared (D63).
		    WHERE status = 'saved' AND expected_total_cents IS NOT NULL AND expected_total_cents <>
		      (SELECT COALESCE(SUM(gross_cents), 0) FROM payments
		       WHERE check_batch_id = check_batches.id)
		   ) AS batchesOff`
	);
	return (
		row ?? { unlinkedSubscriptions: 0, possibleMatches: 0, matchPaymentId: null, batchesOff: 0 }
	);
}

/** today is YYYY-MM-DD on the editor's computer. */
export async function loadHome(sql: Sql, today: string): Promise<HomeView> {
	const year = await loadYear(sql, today);
	const [months, attention] = await Promise.all([loadMonths(sql, year), loadAttention(sql)]);
	return { year, months, attention };
}
