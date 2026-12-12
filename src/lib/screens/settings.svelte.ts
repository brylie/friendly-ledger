// The Settings screen's state and actions (docs/screens/settings.md, D83). The page in
// src/routes/settings/ shows this state. The backup commands, the update check and the
// appearance store run in Tauri, so the page passes them in and this module needs no Tauri.
import {
	loadSettingsView,
	Refused,
	SavedNotApplied,
	saveAccount,
	saveAccountSetting,
	saveTextSetting,
	type AccountRow,
	type AccountSetting,
	type SettingsView,
	type TextSetting
} from '#lib/db/reference.ts';
import type { Sql } from '#lib/db/sql.ts';
import type { Appearance } from '#lib/domain/appearance.ts';
import { restoreMessage, type FolderStatus } from '#lib/domain/backups.ts';
import { checkFailedLine, newestLine } from '#lib/domain/updates.ts';
import { NOT_SHOWN } from '#lib/screens/not-shown.ts';

export type Section = 'organization' | 'letters' | 'accounts';

/** A text field or a menu. Its value goes back to what it was when a change is refused. */
export interface Field {
	value: string;
}

/** The backup commands of the Rust side (`#lib/backups.ts`, D74). */
export interface BackupCommands {
	backupStatus: () => Promise<FolderStatus[]>;
	/** Shows the folder dialog. False when the editor cancelled. */
	chooseBackupFolder: (slot: number) => Promise<boolean>;
	removeBackupFolder: (slot: number) => Promise<void>;
	/** Shows the file dialog. The time the picked file was saved, or null when cancelled. */
	chooseBackup: () => Promise<string | null>;
	restoreBackup: () => Promise<void>;
}

/** Asks for the newest version: the version that is ready, or null when she has the newest. */
export type CheckUpdate = () => Promise<string | null>;

export interface AccountChoice {
	key: AccountSetting;
	label: string;
	accounts: AccountRow[];
	help?: string;
}

export const organizationFields: { key: TextSetting; label: string }[] = [
	{ key: 'org_legal_name', label: 'Legal name' },
	{ key: 'org_publication_name', label: 'Publication name' },
	{ key: 'org_ein', label: 'EIN' }
];

export const letterFields: { key: TextSetting; label: string }[] = [
	{ key: 'letter_signer_name', label: 'Signer' },
	{ key: 'letter_signer_title', label: 'Signer title' }
];

export class SettingsScreen {
	view = $state.raw<SettingsView | null>(null);
	failed = $state(false);
	appearanceError = $state('');
	/** What the last change did, shown in the section it belongs to. */
	status = $state<{ section: Section; ok: boolean; text: string } | null>(null);

	/** The backup folders (D74). null until read. */
	backups = $state.raw<FolderStatus[] | null>(null);
	backupError = $state('');
	/** The time the backup picked for a restore was saved, while she confirms. */
	restoreFrom = $state<string | null>(null);
	restoring = $state(false);

	/** What the last "Check for updates" found (D77). */
	checking = $state(false);
	updateResult = $state<{ ok: boolean; text: string } | null>(null);

	incomeAccounts = $derived(this.view?.accounts.filter((entry) => entry.kind === 'income') ?? []);
	// A suggested contribution goes to an account that is on letters as a contribution.
	contributionAccounts = $derived(
		this.incomeAccounts.filter((entry) => entry.letterRole.startsWith('contribution'))
	);
	expenseAccounts = $derived(this.view?.accounts.filter((entry) => entry.kind === 'expense') ?? []);

	accountChoices = $derived<AccountChoice[]>([
		{
			key: 'contribution_account',
			label: 'A contribution from a person goes to',
			accounts: this.contributionAccounts
		},
		{
			key: 'organization_account',
			label: 'A contribution from an organization goes to',
			accounts: this.contributionAccounts,
			help: 'These menus only offer accounts that count as contributions on letters.'
		},
		{ key: 'paypal_fee_account', label: 'PayPal fees go to', accounts: this.expenseAccounts }
	]);

	constructor(
		private readonly sql: Sql,
		private readonly commands: BackupCommands
	) {}

	async load(): Promise<void> {
		try {
			this.view = await loadSettingsView(this.sql);
		} catch {
			this.failed = true;
		}
	}

	async chooseAppearance(value: Appearance, save: (value: Appearance) => Promise<void>) {
		this.appearanceError = '';
		try {
			await save(value);
		} catch {
			this.appearanceError =
				'Your choice could not be saved, so it will not be kept after a restart.';
		}
	}

	/** Runs one change and says in its section what happened. */
	private async save(section: Section, action: () => Promise<void>): Promise<boolean> {
		let status: { ok: boolean; text: string } = { ok: true, text: 'Saved.' };
		try {
			await action();
		} catch (error) {
			if (!(error instanceof SavedNotApplied)) {
				const why = error instanceof Refused ? error.message : 'The change could not be saved.';
				this.status = { section, ok: false, text: `${why} Nothing was changed.` };
				return false;
			}
			status = { ok: false, text: error.message };
		}
		try {
			this.view = await loadSettingsView(this.sql);
			this.status = { section, ...status };
		} catch {
			this.status = { section, ok: false, text: `${status.text} ${NOT_SHOWN}` };
		}
		return true;
	}

	/** Saves the value of a field. A value that is refused goes back to what it was. */
	private async saveField(
		section: Section,
		field: Field,
		before: string,
		action: (value: string) => Promise<void>
	) {
		if (field.value.trim() === before) return;
		const saved = await this.save(section, () => action(field.value));
		if (!saved) field.value = before;
	}

	saveText(section: Section, key: TextSetting, field: Field): Promise<void> {
		return this.saveField(section, field, this.view?.values[key] ?? '', (value) =>
			saveTextSetting(this.sql, key, value)
		);
	}

	saveAccountChoice(key: AccountSetting, field: Field): Promise<void> {
		return this.saveField('accounts', field, this.view?.values[key] ?? '', (value) =>
			saveAccountSetting(this.sql, key, value)
		);
	}

	/** Saves one account with the value of the field that changed. */
	saveAccountField(
		account: AccountRow,
		field: Field,
		part: 'name' | 'defaultClass'
	): Promise<void> {
		const change = { name: account.name, defaultClass: account.defaultClass };
		return this.saveField('accounts', field, account[part] ?? '', (value) =>
			saveAccount(this.sql, account.code, {
				...change,
				[part]: part === 'defaultClass' && value === '' ? null : value
			})
		);
	}

	async refreshBackups() {
		try {
			this.backups = await this.commands.backupStatus();
		} catch {
			this.backupError = 'The backup folders could not be read.';
		}
	}

	async chooseFolder(slot: number) {
		this.backupError = '';
		try {
			if (await this.commands.chooseBackupFolder(slot)) await this.refreshBackups();
		} catch {
			this.backupError = 'The folder could not be saved. Nothing was changed.';
		}
	}

	async removeFolder(slot: number) {
		this.backupError = '';
		try {
			await this.commands.removeBackupFolder(slot);
			await this.refreshBackups();
		} catch {
			this.backupError = 'The folder could not be removed. Nothing was changed.';
		}
	}

	async pickBackup() {
		this.backupError = '';
		try {
			this.restoreFrom = await this.commands.chooseBackup();
		} catch {
			this.backupError = 'The backup could not be opened. Nothing was changed.';
		}
	}

	cancelRestore() {
		this.restoreFrom = null;
	}

	/** Restores the picked backup, then `reopen` loads the window again. */
	async restore(reopen: () => void) {
		this.restoring = true;
		this.backupError = '';
		try {
			await this.commands.restoreBackup();
			reopen();
		} catch (error) {
			this.backupError = restoreMessage(error);
			this.restoreFrom = null;
		} finally {
			this.restoring = false;
		}
	}

	async checkUpdates(check: CheckUpdate) {
		this.checking = true;
		this.updateResult = null;
		try {
			const version = await check();
			this.updateResult =
				version === null
					? { ok: true, text: newestLine }
					: { ok: true, text: `Version ${version} is ready.` };
		} catch {
			this.updateResult = { ok: false, text: checkFailedLine };
		}
		this.checking = false;
	}
}
