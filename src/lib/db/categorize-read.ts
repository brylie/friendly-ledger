// Reading payments for the Categorize screen (docs/screens/categorize.md, docs/SPEC.md
// sections 5.1, 5.2 and 5.5): the months, the payments of a month and the choices the editor
// has. The changes are in categorize.ts.

import { parseReasonParams, reasonText } from '#lib/domain/reasons.ts';
import type { PlanPrice } from '#lib/domain/suggestions.ts';
import { loadRules } from './rules.ts';
import { placeholders, type Sql } from './sql.ts';

export type PaymentStatus = 'needs_decision' | 'suggested' | 'confirmed' | 'excluded';
export type LineSource = 'suggested' | 'user' | 'plan' | 'imported';

export interface PaymentLine {
	accountCode: string;
	classCode: string | null;
	amountCents: number;
	source: LineSource;
}

export interface PaymentDonor {
	id: number;
	displayName: string;
	/** True when the import that brought this payment also created the donor. */
	isNew: boolean;
	possibleMatch: { id: number; displayName: string; email: string | null } | null;
}

export interface PaymentView {
	id: number;
	source: 'paypal' | 'check';
	/** The number written on a check. null for a PayPal payment. */
	checkNumber: string | null;
	dateLocal: string;
	timeLocal: string | null;
	timeZone: string;
	/** The year whose letter this payment belongs to. */
	taxYear: number;
	/** True when the payment is counted in a letter that was sent: it cannot be changed (D76). */
	inSentLetter: boolean;
	/**
	 * The donor's contribution total for the tax year from their other confirmed payments.
	 * 0 for a payment with no donor.
	 */
	otherContributionCents: number;
	description: string | null;
	grossCents: number;
	feeCents: number;
	currency: string;
	transactionId: string | null;
	payerName: string | null;
	payerEmail: string | null;
	/** Money that left the PayPal balance (D78). Its lines go to expense accounts only. */
	paymentOut: boolean;
	status: PaymentStatus;
	suggestionCode: string | null;
	suggestionReason: string | null;
	suggestedPlanId: number | null;
	/** The I-... ID of a recurring payment. */
	subscriptionId: string | null;
	linkedPlanId: number | null;
	linkedPlanName: string | null;
	refundOf: { dateLocal: string; grossCents: number; currency: string } | null;
	donor: PaymentDonor | null;
	lines: PaymentLine[];
}

export interface MonthSummary {
	year: number;
	month: number;
	closed: boolean;
	/** Payments that are suggested or need a decision. */
	todo: number;
	total: number;
}

export interface Choices {
	/** Active accounts. "expense" accounts are offered only for a payment out (D78). */
	accounts: {
		code: string;
		name: string;
		kind: 'income' | 'expense';
		letterRole: string;
		defaultClass: string | null;
	}[];
	classes: { code: string; name: string }[];
	/** `name` is PayPal's name of the plan. `shortName` is the name in headings and answers. */
	plans: { id: number; name: string; shortName: string; letterDescription: string | null }[];
	/** The letter paragraph for a payment that is part subscription, part contribution. */
	subscriptionSentence: string;
	planPrices: readonly PlanPrice[];
	contributionAccount: string;
	organizationAccount: string;
}

export async function listMonths(sql: Sql): Promise<MonthSummary[]> {
	const rows = await sql.select<{
		year: number;
		month: number;
		status: string;
		todo: number;
		total: number;
	}>(
		`SELECT months.year, months.month, months.status,
		        COALESCE(SUM(payments.status IN ('suggested', 'needs_decision')), 0) AS todo,
		        COUNT(payments.id) AS total
		 FROM months JOIN payments ON payments.month_id = months.id
		 GROUP BY months.id ORDER BY months.year, months.month`
	);
	return rows.map((row) => ({
		year: row.year,
		month: row.month,
		closed: row.status === 'closed',
		todo: row.todo,
		total: row.total
	}));
}

/** The month a payment is in, for opening one payment (docs/screens/categorize.md). */
export async function monthOfPayment(
	sql: Sql,
	paymentId: number
): Promise<{ year: number; month: number } | null> {
	const [row] = await sql.select<{ year: number; month: number }>(
		`SELECT months.year, months.month FROM payments
		 JOIN months ON months.id = payments.month_id WHERE payments.id = ?`,
		[paymentId]
	);
	return row ?? null;
}

/** How many payments in open months are suggested or need a decision. */
export async function countTodo(sql: Sql): Promise<number> {
	const [row] = await sql.select<{ todo: number }>(
		`SELECT COUNT(*) AS todo FROM payments LEFT JOIN months ON months.id = payments.month_id
		 WHERE payments.status IN ('suggested', 'needs_decision')
		   AND COALESCE(months.status, 'open') = 'open'`
	);
	return row?.todo ?? 0;
}

export async function loadChoices(sql: Sql): Promise<Choices> {
	const [accounts, classes, plans, rules, templates] = await Promise.all([
		sql.select<{
			code: string;
			name: string;
			kind: 'income' | 'expense';
			letter_role: string;
			default_class: string | null;
		}>(
			`SELECT code, name, kind, letter_role, default_class FROM accounts
			 WHERE active = 1 ORDER BY code`
		),
		sql.select<{ code: string; name: string }>(
			'SELECT code, name FROM classes WHERE active = 1 ORDER BY sort_order'
		),
		sql.select<{
			id: number;
			name: string;
			short_name: string;
			letter_description: string | null;
		}>('SELECT id, name, short_name, letter_description FROM plans WHERE active = 1 ORDER BY id'),
		loadRules(sql),
		sql.select<{ value: string }>(
			"SELECT value FROM settings WHERE key = 'letter_v2_subscription_sentence'"
		)
	]);
	return {
		accounts: accounts.map((row) => ({
			code: row.code,
			name: row.name,
			kind: row.kind,
			letterRole: row.letter_role,
			defaultClass: row.default_class
		})),
		classes,
		plans: plans.map((row) => ({
			id: row.id,
			name: row.name,
			shortName: row.short_name,
			letterDescription: row.letter_description
		})),
		subscriptionSentence: templates[0]?.value ?? '',
		planPrices: rules.planPrices,
		contributionAccount: rules.contributionAccount,
		organizationAccount: rules.organizationAccount
	};
}

interface PaymentRow {
	id: number;
	in_sent_letter: number;
	source: 'paypal' | 'check';
	check_number: string | null;
	date_local: string;
	time_local: string | null;
	time_zone: string;
	tax_year: number;
	other_contribution_cents: number;
	description_raw: string | null;
	gross_cents: number;
	fee_cents: number;
	currency: string;
	external_id: string | null;
	payer_name_raw: string | null;
	payer_email_raw: string | null;
	is_payment_out: number;
	status: PaymentStatus;
	suggestion_code: string | null;
	suggestion_params: string | null;
	suggested_plan_id: number | null;
	reference_txn_id: string | null;
	import_batch_id: number | null;
	linked_plan_id: number | null;
	linked_plan_name: string | null;
	original_date: string | null;
	original_gross: number | null;
	original_currency: string | null;
	donor_id: number | null;
	donor_name: string | null;
	donor_batch_id: number | null;
	match_id: number | null;
	match_name: string | null;
	match_email: string | null;
}

interface LineRow {
	payment_id: number;
	account_code: string;
	class: string | null;
	amount_cents: number;
	source: LineSource;
}

/**
 * The IDs of the payments counted in a sent letter, from the letters' stored copies (D76).
 * A copy that is not JSON counts as holding no payment.
 */
export const SENT_PAYMENT_IDS = `(
	SELECT ids.value FROM letters,
	  json_each(CASE WHEN json_valid(letters.snapshot) THEN letters.snapshot ELSE '{}' END, '$.paymentIds') AS ids
	WHERE letters.status = 'sent')`;

const PAYMENT_SELECT = `
	SELECT payments.id, payments.source, payments.check_number, payments.date_local, payments.time_local, payments.time_zone,
	       payments.description_raw, payments.gross_cents, payments.fee_cents, payments.currency,
	       payments.external_id, payments.payer_name_raw,
	       payments.payer_email_raw, payments.is_payment_out, payments.status, payments.suggestion_code,
	       payments.suggestion_params, payments.suggested_plan_id, payments.reference_txn_id,
	       payments.import_batch_id, payments.tax_year,
	       payments.id IN ${SENT_PAYMENT_IDS} AS in_sent_letter,
	       (SELECT COALESCE(SUM(allocations.amount_cents), 0)
	        FROM payments AS other
	        JOIN allocations ON allocations.payment_id = other.id
	        JOIN accounts ON accounts.code = allocations.account_code
	        WHERE other.donor_id = payments.donor_id AND other.tax_year = payments.tax_year
	          AND other.id <> payments.id AND other.status = 'confirmed'
	          AND accounts.letter_role IN ('contribution', 'contribution_org')) AS other_contribution_cents,
	       subscriptions.plan_id AS linked_plan_id, plans.name AS linked_plan_name,
	       original.date_local AS original_date, original.gross_cents AS original_gross,
	       original.currency AS original_currency,
	       donors.id AS donor_id, donors.display_name AS donor_name, donors.import_batch_id AS donor_batch_id,
	       match.id AS match_id, match.display_name AS match_name,
	       (SELECT email FROM donor_emails WHERE donor_id = match.id ORDER BY id LIMIT 1) AS match_email
	FROM payments
	LEFT JOIN subscriptions ON subscriptions.subscription_id = payments.reference_txn_id
	LEFT JOIN plans ON plans.id = subscriptions.plan_id
	LEFT JOIN payments AS original ON original.id = payments.refund_of_payment_id
	LEFT JOIN donors ON donors.id = payments.donor_id
	LEFT JOIN donors AS match ON match.id = donors.possible_match_donor_id`;

function toDonor(row: PaymentRow): PaymentDonor | null {
	if (row.donor_id === null) return null;
	return {
		id: row.donor_id,
		displayName: row.donor_name ?? '',
		isNew: row.donor_batch_id !== null && row.donor_batch_id === row.import_batch_id,
		possibleMatch:
			row.match_id === null
				? null
				: { id: row.match_id, displayName: row.match_name ?? '', email: row.match_email }
	};
}

function toView(
	row: PaymentRow,
	lines: readonly LineRow[],
	shortNames: ReadonlyMap<number, string>
): PaymentView {
	const reference = row.reference_txn_id;
	return {
		id: row.id,
		inSentLetter: row.in_sent_letter === 1,
		source: row.source,
		checkNumber: row.check_number,
		dateLocal: row.date_local,
		timeLocal: row.time_local,
		timeZone: row.time_zone,
		taxYear: row.tax_year,
		otherContributionCents: row.other_contribution_cents,
		description: row.description_raw,
		grossCents: row.gross_cents,
		feeCents: row.fee_cents,
		currency: row.currency,
		transactionId: row.external_id,
		payerName: row.payer_name_raw,
		payerEmail: row.payer_email_raw,
		paymentOut: row.is_payment_out === 1,
		status: row.status,
		suggestionCode: row.suggestion_code,
		suggestionReason:
			row.suggestion_code === null
				? null
				: reasonText(row.suggestion_code, parseReasonParams(row.suggestion_params), shortNames),
		suggestedPlanId: row.suggested_plan_id,
		subscriptionId: reference?.startsWith('I-') ? reference : null,
		linkedPlanId: row.linked_plan_id,
		linkedPlanName: row.linked_plan_name,
		refundOf:
			row.original_date === null || row.original_gross === null
				? null
				: {
						dateLocal: row.original_date,
						grossCents: row.original_gross,
						currency: row.original_currency ?? 'USD'
					},
		donor: toDonor(row),
		lines: lines
			.filter((line) => line.payment_id === row.id)
			.map((line) => ({
				accountCode: line.account_code,
				classCode: line.class,
				amountCents: line.amount_cents,
				source: line.source
			}))
	};
}

/** The payments that match `where`, with their lines, oldest first. */
export async function loadViews(
	sql: Sql,
	where: string,
	params: (string | number)[]
): Promise<PaymentView[]> {
	const rows = await sql.select<PaymentRow>(
		`${PAYMENT_SELECT} WHERE ${where} ORDER BY payments.date_local, payments.time_local, payments.id`,
		params
	);
	if (rows.length === 0) return [];
	const lines = await sql.select<LineRow>(
		`SELECT payment_id, account_code, class, amount_cents, source FROM allocations
		 WHERE payment_id IN (${placeholders(rows.length)}) ORDER BY sort_order, id`,
		rows.map((row) => row.id)
	);
	// Every plan, active or not: a reason may name a plan that is no longer offered.
	const plans = await sql.select<{ id: number; short_name: string }>(
		'SELECT id, short_name FROM plans'
	);
	const shortNames = new Map(plans.map((plan) => [plan.id, plan.short_name]));
	return rows.map((row) => toView(row, lines, shortNames));
}

/** The payments of one month, PayPal payments and checks, oldest first. */
export function listPayments(sql: Sql, year: number, month: number): Promise<PaymentView[]> {
	return loadViews(
		sql,
		'payments.month_id = (SELECT id FROM months WHERE year = ? AND month = ?)',
		[year, month]
	);
}
