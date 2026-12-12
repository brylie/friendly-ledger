// Saving, listing and undoing PayPal imports (docs/SPEC.md sections 4.1, 5.5 and 5.6,
// docs/screens/import.md). The decisions are made in src/lib/domain/import-plan.ts; this file
// only reads what the plan needs and writes what the plan says.

import {
	planImport,
	type ImportContext,
	type ImportPlan,
	type KnownDonor,
	type KnownOriginal,
	type PlannedPayment
} from '#lib/domain/import-plan.ts';
import { fallbackKey, readPayPalCsv, type RowOutcome } from '#lib/domain/paypal-csv.ts';
import { SENT_PAYMENT_IDS } from './categorize-read.ts';
import { loadDescriptionRoles, loadRules } from './rules.ts';
import { placeholders, type Param, type Sql, type Statement } from './sql.ts';

export type PreparedImport =
	| { ok: false; missingColumns: string[]; looksLikeStatement: boolean }
	| { ok: true; plan: ImportPlan };

interface OriginalRow {
	id: number;
	external_id: string;
	date_local: string;
	gross_cents: number;
	currency: string;
	donor_id: number | null;
	status: string;
	tax_year: number;
	letter_sent: number;
}

interface LineRow {
	payment_id: number;
	account_code: string;
	class: string | null;
	amount_cents: number;
}

async function loadOriginals(
	sql: Sql,
	rows: readonly RowOutcome[]
): Promise<Map<string, KnownOriginal>> {
	const parents = [
		...new Set(
			rows.flatMap((row) =>
				row.kind === 'payment' && row.role === 'refund' && row.payment.parentTransactionId
					? [row.payment.parentTransactionId]
					: []
			)
		)
	];
	const originals = new Map<string, KnownOriginal>();
	if (parents.length === 0) return originals;
	const found = await sql.select<OriginalRow>(
		`SELECT id, external_id, date_local, gross_cents, currency, donor_id, status, tax_year,
		        EXISTS (SELECT 1 FROM letters WHERE letters.donor_id = payments.donor_id
		                AND letters.tax_year = payments.tax_year AND letters.status = 'sent') AS letter_sent
		 FROM payments
		 WHERE source = 'paypal' AND external_id IN (${placeholders(parents.length)})`,
		parents
	);
	if (found.length === 0) return originals;
	const lines = await sql.select<LineRow>(
		`SELECT payment_id, account_code, class, amount_cents FROM allocations
		 WHERE payment_id IN (${placeholders(found.length)}) ORDER BY sort_order, id`,
		found.map((row) => row.id)
	);
	for (const row of found) {
		originals.set(row.external_id, {
			id: row.id,
			dateLocal: row.date_local,
			grossCents: row.gross_cents,
			currency: row.currency,
			donorId: row.donor_id,
			confirmed: row.status === 'confirmed',
			sentLetterYear: row.letter_sent === 1 ? row.tax_year : null,
			lines: lines
				.filter((line) => line.payment_id === row.id)
				.map((line) => ({
					accountCode: line.account_code,
					classCode: line.class,
					amountCents: line.amount_cents
				}))
		});
	}
	return originals;
}

async function loadDonors(sql: Sql): Promise<KnownDonor[]> {
	const [donors, emails] = await Promise.all([
		sql.select<{ id: number; display_name: string }>(
			'SELECT id, display_name FROM donors WHERE merged_into_id IS NULL ORDER BY id'
		),
		sql.select<{ donor_id: number; email: string }>('SELECT donor_id, email FROM donor_emails')
	]);
	return donors.map((donor) => ({
		id: donor.id,
		displayName: donor.display_name,
		emails: emails.filter((email) => email.donor_id === donor.id).map((email) => email.email)
	}));
}

async function loadContext(sql: Sql, rows: readonly RowOutcome[]): Promise<ImportContext> {
	const [ids, noId, closed, donors, subscriptions, originals, rules] = await Promise.all([
		sql.select<{ external_id: string }>(
			"SELECT external_id FROM payments WHERE source = 'paypal' AND external_id IS NOT NULL"
		),
		sql.select<{
			date_local: string;
			time_local: string | null;
			gross_cents: number;
			payer_email_raw: string | null;
		}>(
			`SELECT date_local, time_local, gross_cents, payer_email_raw FROM payments
			 WHERE source = 'paypal' AND external_id IS NULL`
		),
		sql.select<{ year: number; month: number }>(
			"SELECT year, month FROM months WHERE status = 'closed'"
		),
		loadDonors(sql),
		sql.select<{ subscription_id: string; plan_id: number }>(
			'SELECT subscription_id, plan_id FROM subscriptions'
		),
		loadOriginals(sql, rows),
		loadRules(sql)
	]);
	return {
		existingTransactionIds: new Set(ids.map((row) => row.external_id)),
		existingFallbackKeys: new Set(
			noId.map((row) =>
				fallbackKey({
					dateLocal: row.date_local,
					timeLocal: row.time_local ?? '',
					grossCents: row.gross_cents,
					payerEmail: row.payer_email_raw
				})
			)
		),
		closedMonths: new Set(closed.map((row) => `${row.year}-${String(row.month).padStart(2, '0')}`)),
		donors,
		subscriptionPlans: new Map(subscriptions.map((row) => [row.subscription_id, row.plan_id])),
		originals,
		rules
	};
}

/** Reads the file and works out what importing it would do. Saves nothing. */
export async function prepareImport(sql: Sql, text: string): Promise<PreparedImport> {
	const result = readPayPalCsv(text, await loadDescriptionRoles(sql));
	if (!result.ok) {
		return {
			ok: false,
			missingColumns: result.missingColumns,
			looksLikeStatement: result.looksLikeStatement
		};
	}
	return { ok: true, plan: planImport(result.rows, await loadContext(sql, result.rows)) };
}

async function nextId(sql: Sql, table: 'import_batches' | 'donors' | 'payments'): Promise<number> {
	const [row] = await sql.select<{ next: number }>(
		`SELECT COALESCE(MAX(id), 0) + 1 AS next FROM ${table}`
	);
	return row?.next ?? 1;
}

function insert(table: string, values: Record<string, Param>): Statement {
	const columns = Object.keys(values);
	return {
		sql: `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders(columns.length)})`,
		params: Object.values(values)
	};
}

function paymentStatements(
	planned: PlannedPayment,
	ids: { id: number | null; donorId: number | null; batchId: number }
): Statement[] {
	const { id, donorId, batchId } = ids;
	const { payment, suggestion } = planned;
	const statements: Statement[] = [
		{
			sql: `INSERT INTO payments (
			        id, source, external_id, date_local, time_local, time_zone, tax_year, gross_cents,
			        fee_cents, currency, payer_name_raw, payer_email_raw,
			        description_raw, reference_txn_id, invoice_id, donor_id, is_payment_out, status,
			        suggestion_code, suggestion_params, suggested_plan_id, import_batch_id, month_id)
			      VALUES (?, 'paypal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
			        (SELECT id FROM months WHERE year = ? AND month = ?))`,
			params: [
				id,
				payment.transactionId,
				payment.dateLocal,
				payment.timeLocal,
				payment.timeZone,
				payment.taxYear,
				payment.grossCents,
				payment.feeCents,
				payment.currency,
				payment.payerName,
				payment.payerEmail,
				payment.description,
				payment.subscriptionId ?? payment.parentTransactionId,
				payment.invoiceId,
				donorId,
				planned.paymentOut ? 1 : 0,
				suggestion.status,
				suggestion.code,
				JSON.stringify(suggestion.params),
				suggestion.planId,
				batchId,
				Number(payment.dateLocal.slice(0, 4)),
				Number(payment.dateLocal.slice(5, 7))
			]
		}
	];
	// Lines are stored only for a real suggestion. A payment that needs a decision has none.
	if (suggestion.status !== 'suggested') return statements;
	for (const [index, line] of suggestion.lines.entries()) {
		statements.push(
			insert('allocations', {
				payment_id: id,
				account_code: line.accountCode,
				class: line.classCode,
				amount_cents: line.amountCents,
				source: line.source,
				sort_order: index
			})
		);
	}
	return statements;
}

function batchStatement(batchId: number, fileName: string, plan: ImportPlan): Statement {
	const total = (entries: readonly { count: number }[]): number =>
		entries.reduce((sum, entry) => sum + entry.count, 0);
	return insert('import_batches', {
		id: batchId,
		kind: 'paypal_csv',
		file_name: fileName,
		row_counts: JSON.stringify({
			new: plan.payments.length,
			duplicates: plan.duplicates.length,
			notMoneyIn: total(plan.notMoneyIn),
			closedMonth: total(plan.closedMonths),
			dateFrom: plan.dateRange?.from ?? null,
			dateTo: plan.dateRange?.to ?? null
		})
	});
}

/**
 * Saves a plan in one step: the batch, the new donors, the payments and their suggested split
 * lines. It never changes a payment of another import, so undo can take all of it back. If anything fails, nothing is saved. Returns the batch's ID.
 */
export async function saveImport(sql: Sql, fileName: string, plan: ImportPlan): Promise<number> {
	const [batchId, firstDonorId, firstPaymentId] = await Promise.all([
		nextId(sql, 'import_batches'),
		nextId(sql, 'donors'),
		nextId(sql, 'payments')
	]);
	// IDs are chosen here so the rows can point at each other inside one transaction. If
	// another write took an ID in between, the transaction fails and nothing is saved.
	const donorIds = new Map(plan.newDonors.map((donor, index) => [donor.key, firstDonorId + index]));
	const donorId = (ref: number | null): number | null =>
		ref === null || ref > 0 ? ref : (donorIds.get(ref) ?? null);
	const paymentIds = new Map(
		plan.payments.map((planned, index) => [planned.payment.rowNumber, firstPaymentId + index])
	);

	const statements: Statement[] = [batchStatement(batchId, fileName, plan)];

	const months = new Set(plan.payments.map(({ payment }) => payment.dateLocal.slice(0, 7)));
	for (const month of months) {
		statements.push({
			sql: 'INSERT OR IGNORE INTO months (year, month) VALUES (?, ?)',
			params: [Number(month.slice(0, 4)), Number(month.slice(5, 7))]
		});
	}

	for (const donor of plan.newDonors) {
		const id = donorIds.get(donor.key) ?? null;
		statements.push(
			insert('donors', {
				id,
				display_name: donor.displayName,
				possible_match_donor_id: donorId(donor.possibleMatchRef),
				import_batch_id: batchId
			})
		);
		if (donor.email !== null) {
			statements.push(insert('donor_emails', { donor_id: id, email: donor.email }));
		}
	}

	for (const planned of plan.payments) {
		const id = paymentIds.get(planned.payment.rowNumber) ?? null;
		statements.push(
			...paymentStatements(planned, { id, donorId: donorId(planned.donorRef), batchId })
		);
	}

	// Refund links come last, so the payment they point at is already there.
	for (const { payment, refundOf } of plan.payments) {
		if (refundOf === null) continue;
		const original =
			'stored' in refundOf ? refundOf.stored : (paymentIds.get(refundOf.rowNumber) ?? null);
		statements.push({
			sql: 'UPDATE payments SET refund_of_payment_id = ? WHERE id = ?',
			params: [original, paymentIds.get(payment.rowNumber) ?? null]
		});
	}

	await sql.transaction(statements);
	return batchId;
}

export interface ImportSummary {
	id: number;
	fileName: string;
	importedAt: string;
	dateFrom: string | null;
	dateTo: string | null;
	newPayments: number;
	duplicates: number;
	/** Payments of the batch that are still in the app. */
	paymentCount: number;
	confirmedCount: number;
	/** Why undo is not offered, or null when it is. */
	undoBlocked: string | null;
}

interface BatchRow {
	id: number;
	file_name: string;
	imported_at: string;
	row_counts: string;
	payment_count: number;
	confirmed_count: number;
	closed_count: number;
	sent_count: number;
}

function readCounts(json: string): Record<string, unknown> {
	const parsed: unknown = JSON.parse(json);
	return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
}

/** The import history, newest first. */
export async function listImports(sql: Sql): Promise<ImportSummary[]> {
	const rows = await sql.select<BatchRow>(
		`SELECT import_batches.id, import_batches.file_name, import_batches.imported_at,
		        import_batches.row_counts,
		        COUNT(payments.id) AS payment_count,
		        COALESCE(SUM(payments.status = 'confirmed'), 0) AS confirmed_count,
		        COALESCE(SUM(months.status = 'closed'), 0) AS closed_count,
		        COALESCE(SUM(payments.id IN ${SENT_PAYMENT_IDS}), 0) AS sent_count
		 FROM import_batches
		 LEFT JOIN payments ON payments.import_batch_id = import_batches.id
		 LEFT JOIN months ON months.id = payments.month_id
		 WHERE import_batches.kind = 'paypal_csv'
		 GROUP BY import_batches.id
		 ORDER BY import_batches.id DESC`
	);
	return rows.map((row) => {
		const counts = readCounts(row.row_counts);
		const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
		const count = (value: unknown): number => (typeof value === 'number' ? value : 0);
		return {
			id: row.id,
			fileName: row.file_name,
			importedAt: row.imported_at,
			dateFrom: text(counts.dateFrom),
			dateTo: text(counts.dateTo),
			newPayments: count(counts.new),
			duplicates: count(counts.duplicates),
			paymentCount: row.payment_count,
			confirmedCount: row.confirmed_count,
			undoBlocked: undoBlocked(row)
		};
	});
}

/** Why an import cannot be undone, or null when it can (SPEC.md 5.6, D76). */
function undoBlocked(row: BatchRow): string | null {
	if (row.closed_count > 0) return 'This import has payments in a closed month.';
	if (row.sent_count > 0) return 'This import has payments in a letter that was sent.';
	return null;
}

/**
 * Takes a whole import back: its payments, the donors it created that have no other payments,
 * and the subscription links made by confirming its payments (examples A13).
 */
export async function undoImport(sql: Sql, batchId: number): Promise<void> {
	const batch = (await listImports(sql)).find((entry) => entry.id === batchId);
	if (!batch) throw new Error('This import is not in the app any more.');
	if (batch.undoBlocked !== null) throw new Error(batch.undoBlocked);

	const ofBatch = 'SELECT id FROM payments WHERE import_batch_id = ?';
	await sql.transaction([
		{
			sql: `DELETE FROM subscriptions WHERE linked_by_payment_id IN (${ofBatch})`,
			params: [batchId]
		},
		{
			// A refund from a later import may point at one of these payments.
			sql: `UPDATE payments SET refund_of_payment_id = NULL
			      WHERE refund_of_payment_id IN (${ofBatch})`,
			params: [batchId]
		},
		{ sql: 'DELETE FROM payments WHERE import_batch_id = ?', params: [batchId] },
		{
			sql: `DELETE FROM donors
			      WHERE import_batch_id = ?
			        AND id NOT IN (SELECT donor_id FROM payments WHERE donor_id IS NOT NULL)
			        AND id NOT IN (SELECT donor_id FROM subscriptions WHERE donor_id IS NOT NULL)
			        AND id NOT IN (SELECT merged_into_id FROM donors WHERE merged_into_id IS NOT NULL)`,
			params: [batchId]
		},
		{
			sql: 'UPDATE donors SET import_batch_id = NULL WHERE import_batch_id = ?',
			params: [batchId]
		},
		{
			// A month exists only for its payments. One the import created is empty now.
			sql: `DELETE FROM months
			      WHERE status = 'open'
			        AND id NOT IN (SELECT month_id FROM payments WHERE month_id IS NOT NULL)`,
			params: []
		},
		{ sql: 'DELETE FROM import_batches WHERE id = ?', params: [batchId] }
	]);
}
