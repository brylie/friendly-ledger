import fakeStatement from '../../../tests/fixtures/paypal-statement.csv?raw';
import { listMonths, listPayments } from './categorize-read.ts';
import { confirmPayments } from './categorize.ts';
import { prepareImport, saveImport } from './import.ts';
import type { Sql } from './sql.ts';

/**
 * Fills a new development database with the fake PayPal statement from the tests, through the
 * same import the editor uses, then confirms every suggestion as "Confirm all similar" on
 * Categorize would. So the totals, letters and Close month have something to show, and the
 * payments that need a decision are left for Categorize (D75). Debug builds only: `client.ts`
 * loads this file only when `import.meta.env.DEV` is true, so a release build never holds it.
 * The data is invented (tests/fixtures/README.md).
 */
export async function seedDevDatabase(sql: Sql): Promise<void> {
	const prepared = await prepareImport(sql, fakeStatement);
	if (!prepared.ok) throw new Error('The fake statement could not be read.');
	await saveImport(sql, 'paypal-statement.csv (fake data)', prepared.plan);

	for (const { year, month } of await listMonths(sql)) {
		const suggested = (await listPayments(sql, year, month)).filter(
			(payment) => payment.status === 'suggested'
		);
		await confirmPayments(
			sql,
			suggested.map((payment) => ({
				paymentId: payment.id,
				lines: payment.lines,
				linkPlanId: payment.suggestedPlanId
			}))
		);
	}
}
