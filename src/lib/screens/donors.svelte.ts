// The Donors screen's state and actions (docs/screens/donors.md, D83): the list, the search and
// "Merge two donors". The page in src/routes/donors/ shows this state; the dialog stays there.
import {
	loadDonor,
	loadDonorList,
	searchDonors,
	type DonorListRow,
	type DonorView
} from '#lib/db/donors.ts';
import { listTaxYears, startYear } from '#lib/db/letters.ts';
import { mergeDonors, undoMerge, type MergeUndo } from '#lib/db/merge.ts';
import type { Sql } from '#lib/db/sql.ts';

/** The address as lines, empty when it has no first line (the letter's rule). */
export function addressLines(donor: DonorView): string[] {
	const { addressLine1, addressLine2, city, state, postalCode, country } = donor.fields;
	if (addressLine1 === '') return [];
	const place = [city, [state, postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
	return [addressLine1, addressLine2, place, country].filter(Boolean);
}

/** The address on one line, or "No address". */
export function addressLine(donor: DonorView): string {
	return addressLines(donor).join(', ') || 'No address';
}

function names(list: readonly { fields: { name: string } }[]): string {
	return list.map((donor) => donor.fields.name).join(' and ');
}

export class DonorsScreen {
	donors = $state.raw<DonorListRow[] | null>(null);
	year = $state(0);
	search = $state('');
	failed = $state(false);
	/** The donors ticked for a merge, in the order they were ticked. At most two. */
	ticked = $state<number[]>([]);
	/** The two donors in the merge dialog, in the order of the list. */
	pair = $state.raw<[DonorView, DonorView] | null>(null);
	/** The donor whose name and greeting are kept, and the donor whose address is kept. */
	keepName = $state(0);
	keepAddress = $state(0);
	busy = $state(false);
	/** A message in the merge dialog. */
	mergeError = $state('');
	/** The message after a merge or an undo, with the record "Undo" needs while it is offered. */
	saved = $state<{ text: string; undo: MergeUndo | null } | null>(null);
	error = $state('');

	shown = $derived(this.donors === null ? [] : searchDonors(this.donors, this.search));
	tickedNames = $derived(
		this.ticked.map((id) => this.donors?.find((donor) => donor.id === id)?.name ?? '')
	);
	/** Why the pair cannot be merged, or null (D76). */
	blocked = $derived.by(() => {
		const withLetters = (this.pair ?? []).filter((donor) =>
			donor.letters.some((letter) => letter.status === 'sent')
		);
		if (withLetters.length === 0) return null;
		const who =
			withLetters.length === 1
				? `${names(withLetters)} has a sent letter.`
				: `${names(withLetters)} have sent letters.`;
		return `${who} A sent letter keeps the donor it was sent to, so these donors cannot be merged.`;
	});

	constructor(
		private readonly sql: Sql,
		private readonly today: () => string
	) {}

	// The year Year-end letters starts on (docs/screens/donors.md, "Tax year").
	async load() {
		this.failed = false;
		try {
			this.year = startYear(await listTaxYears(this.sql), this.today());
			this.donors = await loadDonorList(this.sql, this.year);
		} catch {
			this.failed = true;
		}
	}

	toggle(id: number) {
		if (this.ticked.includes(id)) this.ticked = this.ticked.filter((entry) => entry !== id);
		else if (this.ticked.length < 2) this.ticked = [...this.ticked, id];
	}

	clear() {
		this.ticked = [];
	}

	/** Loads the two ticked donors for the dialog. True when the page can open it. */
	async compare(): Promise<boolean> {
		if (this.ticked.length !== 2) return false;
		const order = (this.donors ?? []).map((donor) => donor.id);
		const ids = [...this.ticked].sort((a, b) => order.indexOf(a) - order.indexOf(b));
		this.busy = true;
		this.error = '';
		try {
			const [first, second] = await Promise.all(
				ids.map((id) => loadDonor(this.sql, id, this.year))
			);
			if (!first || !second) {
				this.error = 'This donor is not in the app any more.';
				await this.load();
				this.ticked = [];
				return false;
			}
			this.pair = [first, second];
			this.keepName = first.id;
			const hasAddress = (donor: DonorView) => donor.fields.addressLine1 !== '';
			this.keepAddress = !hasAddress(first) && hasAddress(second) ? second.id : first.id;
			this.mergeError = '';
			return true;
		} catch {
			this.error = 'The donors could not be loaded. Nothing was changed.';
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** Merges the pair. True when it was saved and the dialog can close. */
	async merge(): Promise<boolean> {
		if (this.pair === null || this.blocked !== null) return false;
		const kept = this.pair.find((donor) => donor.id === this.keepName);
		const other = this.pair.find((donor) => donor.id !== this.keepName);
		if (!kept || !other) return false;
		this.busy = true;
		this.mergeError = '';
		try {
			const undo = await mergeDonors(this.sql, kept.id, other.id, this.keepAddress);
			this.saved = {
				text: `${this.pair[0].fields.name} and ${this.pair[1].fields.name} are now one donor: ${kept.fields.name}.`,
				undo
			};
			this.pair = null;
			this.ticked = [];
			await this.load();
			return true;
		} catch {
			this.mergeError = 'The donors could not be merged. Nothing was changed.';
			return false;
		} finally {
			this.busy = false;
		}
	}

	async undo() {
		const undo = this.saved?.undo;
		if (!undo) return;
		this.busy = true;
		this.error = '';
		try {
			await undoMerge(this.sql, undo);
			this.saved = { text: 'The merge was undone.', undo: null };
			await this.load();
		} catch {
			this.saved = null;
			this.error = 'The merge could not be undone. Nothing was changed.';
		} finally {
			this.busy = false;
		}
	}
}
