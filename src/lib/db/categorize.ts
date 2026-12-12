// Changing payments on the Categorize screen (docs/screens/categorize.md, docs/SPEC.md
// sections 5.1, 5.2 and 5.5). Every change is one transaction. The reading is in
// categorize-read.ts.

import { suggestRefund, type KnownOriginal } from '#lib/domain/import-plan.ts';
import {
	checkSplit,
	OTHER_CURRENCY_REASON,
	splitTotalCents,
	suggestSplit
} from '#lib/domain/suggestions.ts';
import {
	loadViews,
	SENT_PAYMENT_IDS,
	type PaymentLine,
	type PaymentStatus,
	type PaymentView
} from './categorize-read.ts';
import { loadDescriptionRoles, loadRules } from './rules.ts';
import { placeholders, type Sql, type Statement } from './sql.ts';

/** What a confirmation changed, so "Undo" can put it back. */
export interface ConfirmUndo {
	paymentId: number;
	status: PaymentStatus;
	lines: PaymentLine[];
	/** The subscription link this confirmation created, or null when it created none. */
	createdLink: string | null;
	dateLocal: string;
	grossCents: number;
	currency: string;
}

async function assertOpen(sql: Sql, paymentIds: readonly number[]): Promise<void> {
	const [row] = await sql.select<{ closed: number }>(
		`SELECT COUNT(*) AS closed FROM payments JOIN months ON months.id = payments.month_id
		 WHERE months.status = 'closed' AND payments.id IN (${placeholders(paymentIds.length)})`,
		[...paymentIds]
	);
	if ((row?.closed ?? 0) > 0)
		throw new Error('This month is closed. Reopen it to change a payment.');
	const [sent] = await sql.select<{ n: number }>(
		`SELECT COUNT(*) AS n FROM payments
		 WHERE payments.id IN ${SENT_PAYMENT_IDS} AND payments.id IN (${placeholders(paymentIds.length)})`,
		[...paymentIds]
	);
	if ((sent?.n ?? 0) > 0) throw new Error('This payment is in a letter that was sent.');
}

function replaceLines(paymentId: number, lines: readonly PaymentLine[]): Statement[] {
	return [
		{ sql: 'DELETE FROM allocations WHERE payment_id = ?', params: [paymentId] },
		...lines.map((line, index) => ({
			sql: `INSERT INTO allocations (payment_id, account_code, class, amount_cents, source, sort_order)
			      VALUES (?, ?, ?, ?, ?, ?)`,
			params: [paymentId, line.accountCode, line.classCode, line.amountCents, line.source, index]
		}))
	];
}

function setStatus(paymentId: number, status: PaymentStatus): Statement {
	return {
		sql: "UPDATE payments SET status = ?, updated_at = datetime('now') WHERE id = ?",
		params: [status, paymentId]
	};
}

/**
 * A refund is suggested from the payment it takes back. When that payment is confirmed, or
 * the confirmation is undone, its refunds that are not confirmed yet get a new suggestion.
 */
async function refundStatements(
	sql: Sql,
	originals: ReadonlyMap<number, KnownOriginal>
): Promise<Statement[]> {
	const ids = [...originals.keys()];
	if (ids.length === 0) return [];
	const refunds = await sql.select<{
		id: number;
		gross_cents: number;
		currency: string;
		tax_year: number;
		original_id: number;
	}>(
		`SELECT payments.id, payments.gross_cents, payments.currency, payments.tax_year,
		        payments.refund_of_payment_id AS original_id
		 FROM payments LEFT JOIN months ON months.id = payments.month_id
		 WHERE payments.refund_of_payment_id IN (${placeholders(ids.length)})
		   AND payments.status IN ('suggested', 'needs_decision')
		   AND COALESCE(months.status, 'open') = 'open'`,
		ids
	);
	return refunds.flatMap((refund) => {
		const original = originals.get(refund.original_id);
		if (!original) return [];
		const suggestion = suggestRefund(
			{ grossCents: refund.gross_cents, currency: refund.currency, taxYear: refund.tax_year },
			original
		);
		return [
			...replaceLines(refund.id, suggestion.status === 'suggested' ? suggestion.lines : []),
			{
				sql: `UPDATE payments SET status = ?, suggestion_code = ?, suggestion_params = ?,
				        suggested_plan_id = NULL, updated_at = datetime('now') WHERE id = ?`,
				params: [suggestion.status, suggestion.code, JSON.stringify(suggestion.params), refund.id]
			}
		];
	});
}

/** A payment out goes to expense accounts only (D78). */
function assertAccountsFit(
	payment: PaymentView,
	lines: readonly PaymentLine[],
	expenseCodes: ReadonlySet<string>
): void {
	if (payment.paymentOut && !lines.every((line) => expenseCodes.has(line.accountCode))) {
		throw new Error('A payment out goes to an expense account. Choose one of those.');
	}
}

function assertAddsUp(payment: PaymentView, lines: readonly PaymentLine[]): void {
	const total = splitTotalCents(payment);
	if (total === null) throw new Error(OTHER_CURRENCY_REASON);
	const check = checkSplit(total, lines);
	if (!check.canConfirm) throw new Error(check.message ?? 'Add at least one line.');
}

export interface Confirmation {
	paymentId: number;
	lines: readonly PaymentLine[];
	/** The plan to link the payment's subscription ID to, when it is not linked yet. */
	linkPlanId: number | null;
}

/**
 * Confirms payments in one step. Each payment's lines must add up to its amount. Returns what
 * "Undo" needs.
 */
export async function confirmPayments(
	sql: Sql,
	confirmations: readonly Confirmation[]
): Promise<ConfirmUndo[]> {
	if (confirmations.length === 0) return [];
	const ids = confirmations.map((entry) => entry.paymentId);
	await assertOpen(sql, ids);
	const current = await loadViews(sql, `payments.id IN (${placeholders(ids.length)})`, ids);
	const byId = new Map(current.map((payment) => [payment.id, payment]));
	const expense = await sql.select<{ code: string }>(
		"SELECT code FROM accounts WHERE kind = 'expense'"
	);
	const expenseCodes = new Set(expense.map((row) => row.code));

	const statements: Statement[] = [];
	const undo: ConfirmUndo[] = [];
	const originals = new Map<number, KnownOriginal>();
	// Two payments of one subscription in the same step create the link only once.
	const linkedNow = new Set<string>();
	for (const { paymentId, lines, linkPlanId } of confirmations) {
		const payment = byId.get(paymentId);
		if (!payment) throw new Error('This payment is not in the app any more.');
		assertAddsUp(payment, lines);
		assertAccountsFit(payment, lines, expenseCodes);

		const subscription = payment.subscriptionId;
		const createsLink =
			subscription !== null &&
			linkPlanId !== null &&
			payment.linkedPlanId === null &&
			!linkedNow.has(subscription);
		statements.push(...replaceLines(paymentId, lines), setStatus(paymentId, 'confirmed'));
		if (createsLink) {
			linkedNow.add(subscription);
			statements.push({
				sql: `INSERT INTO subscriptions (subscription_id, plan_id, donor_id, linked_by_payment_id)
				      VALUES (?, ?, ?, ?)`,
				params: [subscription, linkPlanId, payment.donor?.id ?? null, paymentId]
			});
		}
		originals.set(paymentId, {
			id: paymentId,
			dateLocal: payment.dateLocal,
			grossCents: payment.grossCents,
			currency: payment.currency,
			confirmed: true,
			lines,
			sentLetterYear: null
		});
		undo.push({
			paymentId,
			status: payment.status,
			lines: payment.lines,
			createdLink: createsLink ? subscription : null,
			dateLocal: payment.dateLocal,
			grossCents: payment.grossCents,
			currency: payment.currency
		});
	}
	statements.push(...(await refundStatements(sql, originals)));
	await sql.transaction(statements);
	return undo;
}

/** Puts confirmed payments back as they were, and removes the links the confirmation created. */
export async function undoConfirm(sql: Sql, undo: readonly ConfirmUndo[]): Promise<void> {
	if (undo.length === 0) return;
	await assertOpen(
		sql,
		undo.map((entry) => entry.paymentId)
	);
	const statements: Statement[] = [];
	const originals = new Map<number, KnownOriginal>();
	for (const entry of undo) {
		originals.set(entry.paymentId, {
			id: entry.paymentId,
			dateLocal: entry.dateLocal,
			grossCents: entry.grossCents,
			currency: entry.currency,
			confirmed: entry.status === 'confirmed',
			lines: entry.lines,
			// A payment in a sent letter cannot be changed, so it is never confirmed or undone here.
			sentLetterYear: null
		});
		statements.push(
			...replaceLines(entry.paymentId, entry.lines),
			setStatus(entry.paymentId, entry.status)
		);
		if (entry.createdLink !== null) {
			statements.push({
				sql: 'DELETE FROM subscriptions WHERE subscription_id = ? AND linked_by_payment_id = ?',
				params: [entry.createdLink, entry.paymentId]
			});
		}
	}
	statements.push(...(await refundStatements(sql, originals)));
	await sql.transaction(statements);
}

/** "Not income": the payment leaves the queue. restorePayment brings it back. */
export async function markNotIncome(sql: Sql, paymentId: number): Promise<void> {
	await assertOpen(sql, [paymentId]);
	await sql.transaction([...replaceLines(paymentId, []), setStatus(paymentId, 'excluded')]);
}

export async function restorePayment(sql: Sql, paymentId: number): Promise<void> {
	await assertOpen(sql, [paymentId]);
	await sql.transaction([setStatus(paymentId, 'needs_decision')]);
}

/**
 * Suggests again for every PayPal payment that is not confirmed, after a price or an account
 * changed in Settings. Left alone: confirmed payments, payments marked as not
 * income, payments in a closed month, refunds, checks, and a payment with a line the editor
 * entered herself.
 */
export async function resuggestOpenPayments(sql: Sql): Promise<void> {
	const statements = await resuggestStatements(sql);
	if (statements.length > 0) await sql.transaction(statements);
}

/**
 * Works out the suggestion again for every payment that is not confirmed yet. It leaves a
 * payment alone when one of its lines is the editor's own: entered by her, or imported from her
 * spreadsheet. Lines from a price or a linked plan are the app's. Checks are left alone: the app suggests nothing for a check.
 */
async function resuggestStatements(sql: Sql): Promise<Statement[]> {
	const [payments, rules, roles] = await Promise.all([
		loadViews(
			sql,
			`NOT EXISTS (SELECT 1 FROM allocations WHERE allocations.payment_id = payments.id
			             AND allocations.source IN ('user', 'imported'))
			 AND payments.status IN ('suggested', 'needs_decision')
			 AND payments.source = 'paypal' AND payments.refund_of_payment_id IS NULL AND payments.gross_cents > 0
			 AND (payments.month_id IS NULL OR payments.month_id NOT IN (SELECT id FROM months WHERE status = 'closed'))`,
			[]
		),
		loadRules(sql),
		loadDescriptionRoles(sql)
	]);
	const known = new Map(roles.map(([description, role]) => [description.toLowerCase(), role]));
	const statements: Statement[] = [];
	for (const payment of payments) {
		const role = known.get((payment.description ?? '').toLowerCase());
		if (role === 'refund' || role === 'not_money_in') continue;
		const suggestion = suggestSplit(
			{
				dateLocal: payment.dateLocal,
				grossCents: payment.grossCents,
				feeCents: payment.feeCents,
				currency: payment.currency,
				transactionId: payment.transactionId,
				role: role ?? 'unknown',
				subscriptionId: payment.subscriptionId,
				linkedPlanId: payment.linkedPlanId,
				payerName: payment.payerName
			},
			rules
		);
		statements.push(
			...replaceLines(payment.id, suggestion.status === 'suggested' ? suggestion.lines : []),
			{
				sql: `UPDATE payments SET status = ?, suggestion_code = ?, suggestion_params = ?,
				        suggested_plan_id = ?, updated_at = datetime('now') WHERE id = ?`,
				params: [
					suggestion.status,
					suggestion.code,
					JSON.stringify(suggestion.params),
					suggestion.planId,
					payment.id
				]
			}
		);
	}
	return statements;
}

/**
 * Answers a "Possible match". "Same person" moves the new donor's emails, payments and
 * subscriptions to the existing donor and removes the new one. "New donor" keeps both.
 */
export async function answerPossibleMatch(
	sql: Sql,
	donorId: number,
	samePerson: boolean
): Promise<void> {
	const [donor] = await sql.select<{ possible_match_donor_id: number | null }>(
		'SELECT possible_match_donor_id FROM donors WHERE id = ?',
		[donorId]
	);
	const existing = donor?.possible_match_donor_id ?? null;
	if (existing === null) return;
	if (!samePerson) {
		await sql.transaction([
			{ sql: 'UPDATE donors SET possible_match_donor_id = NULL WHERE id = ?', params: [donorId] }
		]);
		return;
	}
	await sql.transaction([
		{ sql: 'UPDATE donor_emails SET donor_id = ? WHERE donor_id = ?', params: [existing, donorId] },
		{ sql: 'UPDATE payments SET donor_id = ? WHERE donor_id = ?', params: [existing, donorId] },
		{
			sql: 'UPDATE subscriptions SET donor_id = ? WHERE donor_id = ?',
			params: [existing, donorId]
		},
		{
			sql: 'UPDATE donors SET possible_match_donor_id = ? WHERE possible_match_donor_id = ?',
			params: [existing, donorId]
		},
		{
			// A donor merged into this one on the Donors screen (D84) now counts as the existing donor.
			sql: 'UPDATE donors SET merged_into_id = ? WHERE merged_into_id = ?',
			params: [existing, donorId]
		},
		{ sql: 'DELETE FROM donors WHERE id = ?', params: [donorId] }
	]);
}

export interface DonorChoice {
	id: number;
	displayName: string;
	email: string | null;
}

/** The donors a payment can be moved to, by name. */
export function listDonors(sql: Sql): Promise<DonorChoice[]> {
	return sql.select<DonorChoice>(
		`SELECT donors.id, donors.display_name AS displayName,
		        (SELECT email FROM donor_emails WHERE donor_id = donors.id ORDER BY id LIMIT 1) AS email
		 FROM donors WHERE donors.merged_into_id IS NULL
		 ORDER BY donors.display_name COLLATE NOCASE, donors.id`
	);
}

/**
 * "Change" on the donor line: moves one payment to another donor, or to a new donor named
 * after the payer. Only this payment moves. The payer's email stays with the donor it had,
 * so later imports still match that donor.
 */
export async function changeDonor(
	sql: Sql,
	paymentId: number,
	target: number | 'new'
): Promise<void> {
	await assertOpen(sql, [paymentId]);
	// A payment and its refunds stay with one donor, so the pair still adds up to nothing on
	// that donor's letter (examples C1).
	const [self] = await sql.select<{ original: number | null }>(
		'SELECT refund_of_payment_id AS original FROM payments WHERE id = ?',
		[paymentId]
	);
	if (self && self.original !== null) {
		throw new Error(
			'This is a refund. Change the donor of the payment it takes back, and the refund moves with it.'
		);
	}
	const refunds = await sql.select<{ id: number; closed: number }>(
		`SELECT payments.id, COALESCE(months.status = 'closed', 0) AS closed
		 FROM payments LEFT JOIN months ON months.id = payments.month_id
		 WHERE payments.refund_of_payment_id = ?`,
		[paymentId]
	);
	if (refunds.some((refund) => refund.closed === 1)) {
		throw new Error('A refund of this payment is in a closed month. Reopen that month first.');
	}
	const statements: Statement[] = [];
	let donorId: number;
	if (target === 'new') {
		const [next] = await sql.select<{ id: number }>(
			'SELECT COALESCE(MAX(id), 0) + 1 AS id FROM donors'
		);
		donorId = next?.id ?? 1;
		statements.push({
			// The donor takes the payment's import batch, so the screen says "New donor" and
			// undoing that import removes the donor with its payment.
			sql: `INSERT INTO donors (id, display_name, import_batch_id)
			      SELECT ?, COALESCE(payer_name_raw, payer_email_raw, 'No name'), import_batch_id
			      FROM payments WHERE id = ?`,
			params: [donorId, paymentId]
		});
	} else {
		const [donor] = await sql.select<{ id: number }>('SELECT id FROM donors WHERE id = ?', [
			target
		]);
		if (!donor) throw new Error('This donor is no longer in the list.');
		donorId = target;
	}
	statements.push({
		sql: `UPDATE payments SET donor_id = ?, updated_at = datetime('now')
		      WHERE id = ? OR refund_of_payment_id = ?`,
		params: [donorId, paymentId, paymentId]
	});
	await sql.transaction(statements);
}
