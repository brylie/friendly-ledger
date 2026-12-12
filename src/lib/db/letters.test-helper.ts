// Test helper for the Year-end letters tests: donors, plans and payments written straight into
// a test database. All names are fake. Not used by the app.

import type { TestSql } from './test-sql.ts';

export interface PaymentInput {
	donorId: number;
	date: string;
	lines: [string, number][];
	taxYear?: number;
	status?: string;
	refundOf?: number;
	subscriptionId?: string;
	suggestedPlanId?: number;
	source?: 'paypal' | 'check';
}

/** The helpers, writing into `sql`. */
export function letterFixture(sql: TestSql) {
	function donor(
		name: string,
		options: { greeting?: string; street?: string; mergedInto?: number } = {}
	): number {
		sql.run(
			`INSERT INTO donors (display_name, greeting, address_line1, city, state, postal_code,
			   merged_into_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			[
				name,
				options.greeting ?? null,
				options.street ?? null,
				options.street === undefined ? null : 'Faketown',
				options.street === undefined ? null : 'CA',
				options.street === undefined ? null : '90000',
				options.mergedInto ?? null
			]
		);
		return lastId();
	}

	function lastId(): number {
		return sql.all<{ id: number }>('SELECT last_insert_rowid() AS id')[0]?.id ?? 0;
	}

	function planId(name: string): number {
		return sql.all<{ id: number }>('SELECT id FROM plans WHERE name = ?', [name])[0]?.id ?? 0;
	}

	function pay(input: PaymentInput): number {
		const gross = input.lines.reduce((sum, [, cents]) => sum + cents, 0);
		sql.run(
			`INSERT INTO payments (source, date_local, time_zone, tax_year, gross_cents, donor_id, status,
			   refund_of_payment_id, reference_txn_id, suggested_plan_id)
			 VALUES (?, ?, 'America/Los_Angeles', ?, ?, ?, ?, ?, ?, ?)`,
			[
				input.source ?? 'paypal',
				input.date,
				input.taxYear ?? Number(input.date.slice(0, 4)),
				gross,
				input.donorId,
				input.status ?? 'confirmed',
				input.refundOf ?? null,
				input.subscriptionId ?? null,
				input.suggestedPlanId ?? null
			]
		);
		const id = lastId();
		for (const [index, [account, cents]] of input.lines.entries()) {
			sql.run(
				`INSERT INTO allocations (payment_id, account_code, amount_cents, source, sort_order)
				 VALUES (?, ?, ?, 'user', ?)`,
				[id, account, cents, index]
			);
		}
		return id;
	}

	function link(subscriptionId: string, plan: string, donorId: number): void {
		sql.run('INSERT INTO subscriptions (subscription_id, plan_id, donor_id) VALUES (?, ?, ?)', [
			subscriptionId,
			planId(plan),
			donorId
		]);
	}

	return { donor, lastId, planId, pay, link };
}
