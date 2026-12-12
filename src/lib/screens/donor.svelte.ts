// The Donor screen's state and actions (docs/screens/donor-detail.md, D83): one donor's name,
// greeting and address, and saving them. The page in src/routes/donors/[donor]/ shows this state.
import { loadDonor, saveDonor, type DonorFields, type DonorView } from '#lib/db/donors.ts';
import { listTaxYears, startYear } from '#lib/db/letters.ts';
import type { Sql } from '#lib/db/sql.ts';
import { NOT_SHOWN } from '#lib/screens/not-shown.ts';

export class DonorScreen {
	view = $state.raw<DonorView | null>(null);
	/** The form's fields. The inputs bind to them. */
	fields = $state<DonorFields | null>(null);
	missing = $state(false);
	failed = $state(false);
	saving = $state(false);
	nameMissing = $state(false);
	result = $state<{ ok: boolean; text: string } | null>(null);

	hasSentLetter = $derived(this.view?.letters.some((letter) => letter.status === 'sent') ?? false);
	storedThisYear = $derived(
		this.view?.letters.some((letter) => letter.taxYear === this.view?.lettersYear) ?? false
	);

	constructor(
		private readonly sql: Sql,
		private readonly today: () => string
	) {}

	async load(donorId: number): Promise<void> {
		this.failed = false;
		this.missing = false;
		this.view = null;
		this.result = null;
		this.nameMissing = false;
		try {
			// The year Year-end letters starts on, for the "not sent yet" line.
			const lettersYear = startYear(await listTaxYears(this.sql), this.today());
			this.view = await loadDonor(this.sql, donorId, lettersYear);
			this.fields = this.view === null ? null : { ...this.view.fields };
			this.missing = this.view === null;
		} catch {
			this.failed = true;
		}
	}

	async save(): Promise<void> {
		if (this.view === null || this.fields === null) return;
		this.saving = true;
		this.result = null;
		try {
			const saved = await saveDonor(this.sql, this.view.id, this.fields);
			this.nameMissing = !saved.ok;
			if (!saved.ok) {
				this.result = { ok: false, text: 'Type a name. Nothing was saved.' };
				return;
			}
		} catch {
			this.result = { ok: false, text: 'The changes could not be saved. Nothing was changed.' };
			this.saving = false;
			return;
		}
		try {
			this.view = await loadDonor(this.sql, this.view.id, this.view.lettersYear);
			this.fields = this.view === null ? null : { ...this.view.fields };
			this.result = { ok: true, text: 'Saved.' };
		} catch {
			this.result = { ok: false, text: `Saved. ${NOT_SHOWN}` };
		} finally {
			this.saving = false;
		}
	}
}
