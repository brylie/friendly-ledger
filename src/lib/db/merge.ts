// Merging two donors and undoing it (docs/screens/donors.md, "Merge two donors", D84).

import type { Sql } from './sql.ts';

/** The rows a merge changed, with their values from before, so "Undo" can write them back. */
export interface MergeUndo {
	keptId: number;
	mergedId: number;
	/** Full donor rows: the two donors and every donor that pointed at the merged one. */
	donors: DonorUndoRow[];
	/** id, then updated_at, of each moved row. */
	emails: [number, string][];
	payments: [number, string][];
	subscriptions: [string, string][];
}

interface DonorUndoRow {
	id: number;
	display_name: string;
	greeting: string | null;
	address_line1: string | null;
	address_line2: string | null;
	city: string | null;
	state: string | null;
	postal_code: string | null;
	country: string | null;
	notes: string | null;
	merged_into_id: number | null;
	possible_match_donor_id: number | null;
	updated_at: string;
}

const ADDRESS = [
	'address_line1',
	'address_line2',
	'city',
	'state',
	'postal_code',
	'country'
] as const;

/** "a = ?, b = ?" for the columns. */
function assignments(columns: readonly string[]): string {
	return columns.map((column) => column + ' = ?').join(', ');
}

const DONOR_UNDO_COLUMNS = [
	'display_name',
	'greeting',
	...ADDRESS,
	'notes',
	'merged_into_id',
	'possible_match_donor_id',
	'updated_at'
] as const;

/**
 * Merges two donors (docs/screens/donors.md, "Merge two donors", D84). `keptId` is the donor
 * whose name and greeting stay; `addressFromId` is the donor whose address is kept. The other
 * donor's emails, payments and subscription links move to the kept donor, and the other donor
 * is marked as merged into it. Refused when either donor has a sent letter (D76).
 */
export async function mergeDonors(
	sql: Sql,
	keptId: number,
	mergedId: number,
	addressFromId: number
): Promise<MergeUndo> {
	if (keptId === mergedId) throw new Error('Pick two different donors.');
	const pair = await sql.select<DonorUndoRow>(
		`SELECT * FROM donors WHERE id IN (?, ?) AND merged_into_id IS NULL`,
		[keptId, mergedId]
	);
	const kept = pair.find((donor) => donor.id === keptId);
	const merged = pair.find((donor) => donor.id === mergedId);
	if (kept === undefined || merged === undefined)
		throw new Error('This donor is not in the app any more.');
	const [sent] = await sql.select<{ n: number }>(
		`SELECT COUNT(*) AS n FROM letters WHERE status = 'sent' AND donor_id IN (?, ?)`,
		[keptId, mergedId]
	);
	if ((sent?.n ?? 0) > 0) throw new Error('A donor with a sent letter cannot be merged.');

	const [pointing, emails, payments, subscriptions] = await Promise.all([
		sql.select<DonorUndoRow>(
			`SELECT * FROM donors
			 WHERE id NOT IN (?, ?) AND (merged_into_id = ? OR possible_match_donor_id = ?)`,
			[keptId, mergedId, mergedId, mergedId]
		),
		sql.select<{ id: number; updated_at: string }>(
			'SELECT id, updated_at FROM donor_emails WHERE donor_id = ?',
			[mergedId]
		),
		sql.select<{ id: number; updated_at: string }>(
			'SELECT id, updated_at FROM payments WHERE donor_id = ?',
			[mergedId]
		),
		sql.select<{ subscription_id: string; updated_at: string }>(
			'SELECT subscription_id, updated_at FROM subscriptions WHERE donor_id = ?',
			[mergedId]
		)
	]);

	const now = "updated_at = datetime('now')";
	const address = addressFromId === mergedId ? merged : kept;
	await sql.transaction([
		{
			sql: `UPDATE donor_emails SET donor_id = ?, ${now} WHERE donor_id = ?`,
			params: [keptId, mergedId]
		},
		{
			sql: `UPDATE payments SET donor_id = ?, ${now} WHERE donor_id = ?`,
			params: [keptId, mergedId]
		},
		{
			sql: `UPDATE subscriptions SET donor_id = ?, ${now} WHERE donor_id = ?`,
			params: [keptId, mergedId]
		},
		{
			sql: `UPDATE donors SET merged_into_id = ?, ${now} WHERE merged_into_id = ?`,
			params: [keptId, mergedId]
		},
		{
			// The merge answers a "Possible match" between the two donors.
			sql: `UPDATE donors SET possible_match_donor_id = CASE WHEN id = ? THEN NULL ELSE ? END, ${now}
			      WHERE possible_match_donor_id = ? AND id <> ?`,
			params: [keptId, keptId, mergedId, mergedId]
		},
		{
			sql: `UPDATE donors SET ${assignments(ADDRESS)}, ${now}
			      WHERE id = ?`,
			params: [...ADDRESS.map((column) => address[column]), keptId]
		},
		{ sql: `UPDATE donors SET merged_into_id = ?, ${now} WHERE id = ?`, params: [keptId, mergedId] }
	]);

	return {
		keptId,
		mergedId,
		donors: [kept, merged, ...pointing].map((row) => pick(row)),
		emails: emails.map((row) => [row.id, row.updated_at]),
		payments: payments.map((row) => [row.id, row.updated_at]),
		subscriptions: subscriptions.map((row) => [row.subscription_id, row.updated_at])
	};
}

function pick(row: DonorUndoRow): DonorUndoRow {
	const copy = { id: row.id } as DonorUndoRow;
	for (const column of DONOR_UNDO_COLUMNS) Object.assign(copy, { [column]: row[column] });
	return copy;
}

/**
 * Takes a merge back exactly, from the record `mergeDonors` returned. False, with nothing
 * changed, when the record no longer fits: the merged donor is gone or points elsewhere.
 */
export async function undoMerge(sql: Sql, undo: MergeUndo): Promise<boolean> {
	const [merged] = await sql.select<{ merged_into_id: number | null }>(
		'SELECT merged_into_id FROM donors WHERE id = ?',
		[undo.mergedId]
	);
	if (merged?.merged_into_id !== undo.keptId) return false;
	const back = (table: string, key: string) => (row: [number | string, string]) => ({
		sql: `UPDATE ${table} SET donor_id = ?, updated_at = ? WHERE ${key} = ?`,
		params: [undo.mergedId, row[1], row[0]]
	});
	await sql.transaction([
		...undo.emails.map(back('donor_emails', 'id')),
		...undo.payments.map(back('payments', 'id')),
		...undo.subscriptions.map(back('subscriptions', 'subscription_id')),
		...undo.donors.map((row) => ({
			sql: `UPDATE donors SET ${assignments(DONOR_UNDO_COLUMNS)}
			      WHERE id = ?`,
			params: [...DONOR_UNDO_COLUMNS.map((column) => row[column]), row.id]
		}))
	]);
	return true;
}
