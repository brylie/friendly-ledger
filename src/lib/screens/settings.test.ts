// The Settings screen's state and actions against a real SQLite database
// (docs/screens/settings.md). The backup commands and the update check are fakes.
// All names and paths are fake.

import { beforeEach, describe, expect, it } from 'vitest';
import { createTestSql, type TestSql } from '#lib/db/test-sql.ts';
import type { Param } from '#lib/db/sql.ts';
import type { FolderStatus } from '#lib/domain/backups.ts';
import { SettingsScreen, type BackupCommands } from './settings.svelte.ts';

let sql: TestSql;
let screen: SettingsScreen;
let folders: FolderStatus[];
let commands: BackupCommands;

const folder: FolderStatus = {
	slot: 1,
	path: '/Volumes/Example Drive/Backups',
	name: 'Backups',
	found: true,
	newest: '2026-12-11-160500',
	failed: false
};

beforeEach(async () => {
	sql = createTestSql();
	folders = [];
	commands = {
		backupStatus: () => Promise.resolve(folders),
		chooseBackupFolder: () => {
			folders = [folder];
			return Promise.resolve(true);
		},
		removeBackupFolder: () => {
			folders = [];
			return Promise.resolve();
		},
		chooseBackup: () => Promise.resolve('2026-12-11-160500'),
		restoreBackup: () => Promise.resolve()
	};
	screen = new SettingsScreen(sql, commands);
	await screen.load();
});

function setting(key: string): string | undefined {
	return sql.all<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])[0]?.value;
}

describe('SettingsScreen', () => {
	it('loads the settings and the account menus', () => {
		expect(screen.failed).toBe(false);
		expect(screen.view?.values.time_zone).toBe('America/Los_Angeles');
		expect(screen.incomeAccounts.every((entry) => entry.kind === 'income')).toBe(true);
		expect(screen.contributionAccounts.map((entry) => entry.code)).toEqual([
			'420',
			'420.2',
			'420.31',
			'420.32',
			'420.33'
		]);
		expect(screen.accountChoices.map((choice) => choice.label)).toEqual([
			'A contribution from a person goes to',
			'A contribution from an organization goes to',
			'PayPal fees go to'
		]);
		expect(screen.accountChoices[2]?.accounts.every((entry) => entry.kind === 'expense')).toBe(
			true
		);
	});

	it('saves a text field and says so in its section', async () => {
		const field = { value: 'Example Letter Signer' };
		await screen.saveText('letters', 'letter_signer_name', field);
		expect(setting('letter_signer_name')).toBe('Example Letter Signer');
		expect(screen.view?.values.letter_signer_name).toBe('Example Letter Signer');
		expect(screen.status).toEqual({ section: 'letters', ok: true, text: 'Saved.' });
	});

	it('does nothing when the value did not change', async () => {
		const before = screen.view?.values.org_ein ?? '';
		await screen.saveText('organization', 'org_ein', { value: ` ${before} ` });
		expect(screen.status).toBeNull();
	});

	it('puts a refused value back and says why', async () => {
		const before = screen.view?.values.org_ein ?? '';
		const field = { value: '12345' };
		await screen.saveText('organization', 'org_ein', field);
		expect(field.value).toBe(before);
		expect(setting('org_ein')).toBe(before);
		expect(screen.status).toEqual({
			section: 'organization',
			ok: false,
			text: 'The EIN has two digits, a hyphen and seven digits, for example 12-3456789. Nothing was changed.'
		});

		const name = { value: '  ' };
		await screen.saveText('organization', 'org_legal_name', name);
		expect(screen.status?.text).toBe('The legal name cannot be empty. Nothing was changed.');
	});

	it('says when a change could not be saved', async () => {
		const before = screen.view?.values.letter_signer_title ?? '';
		sql.transaction = () => Promise.reject(new Error('disk busy'));
		const field = { value: 'Example Title' };
		await screen.saveText('letters', 'letter_signer_title', field);
		expect(field.value).toBe(before);
		expect(screen.status).toEqual({
			section: 'letters',
			ok: false,
			text: 'The change could not be saved. Nothing was changed.'
		});
	});

	it('saves an account name, its class and an account choice', async () => {
		const account = screen.incomeAccounts.find((entry) => entry.code === '410');
		if (!account) throw new Error('account 410 missing');
		await screen.saveAccountField(account, { value: 'Example Ads' }, 'name');
		expect(screen.status).toEqual({ section: 'accounts', ok: true, text: 'Saved.' });
		const renamed = screen.incomeAccounts.find((entry) => entry.code === '410');
		expect(renamed?.name).toBe('Example Ads');

		if (!renamed) throw new Error('account 410 missing');
		await screen.saveAccountField(renamed, { value: 'web' }, 'defaultClass');
		expect(screen.incomeAccounts.find((entry) => entry.code === '410')?.defaultClass).toBe('web');

		const empty = { value: '' };
		await screen.saveAccountField(renamed, empty, 'name');
		expect(empty.value).toBe('Example Ads');
		expect(screen.status?.text).toBe(
			'The name of an account cannot be empty. Nothing was changed.'
		);

		await screen.saveAccountChoice('contribution_account', { value: '420.31' });
		expect(setting('contribution_account')).toBe('420.31');
		expect(screen.status).toEqual({ section: 'accounts', ok: true, text: 'Saved.' });
	});

	it('keeps a saved value when the open payments could not be updated', async () => {
		const select = sql.select.bind(sql);
		// Fails only the step that suggests again for the open payments.
		sql.select = <T>(query: string, params?: Param[]) =>
			query.includes("allocations.source IN ('user', 'imported')")
				? Promise.reject(new Error('disk busy'))
				: select<T>(query, params);
		const field = { value: '420.31' };
		await screen.saveAccountChoice('contribution_account', field);
		expect(field.value).toBe('420.31');
		expect(screen.view?.values.contribution_account).toBe('420.31');
		expect(screen.status).toEqual({
			section: 'accounts',
			ok: false,
			text: 'The change was saved, but the payments you have not confirmed could not be updated. Close the app, open it again and save this value once more.'
		});
	});

	it('marks the screen as failed when the database cannot be read', async () => {
		sql.select = () => Promise.reject(new Error('disk busy'));
		const broken = new SettingsScreen(sql, commands);
		await broken.load();
		expect(broken.failed).toBe(true);
		expect(broken.view).toBeNull();
	});

	it('explains an appearance that could not be saved', async () => {
		const chosen: string[] = [];
		await screen.chooseAppearance('light', (value) => {
			chosen.push(value);
			return Promise.resolve();
		});
		expect(chosen).toEqual(['light']);
		expect(screen.appearanceError).toBe('');
		await screen.chooseAppearance('dark', () => Promise.reject(new Error('disk busy')));
		expect(screen.appearanceError).toBe(
			'Your choice could not be saved, so it will not be kept after a restart.'
		);
	});
});

describe('SettingsScreen backups', () => {
	it('reads, chooses and removes a folder', async () => {
		await screen.refreshBackups();
		expect(screen.backups).toEqual([]);
		await screen.chooseFolder(1);
		expect(screen.backups).toEqual([folder]);
		await screen.removeFolder(1);
		expect(screen.backups).toEqual([]);
		expect(screen.backupError).toBe('');
	});

	it('changes nothing when a dialog is cancelled', async () => {
		let reads = 0;
		screen = new SettingsScreen(sql, {
			...commands,
			backupStatus: () => {
				reads += 1;
				return Promise.resolve(folders);
			},
			chooseBackupFolder: () => Promise.resolve(false),
			chooseBackup: () => Promise.resolve(null)
		});
		await screen.chooseFolder(1);
		expect(reads).toBe(0);
		expect(screen.backups).toBeNull();
		await screen.pickBackup();
		expect(screen.restoreFrom).toBeNull();
		expect(screen.backupError).toBe('');
	});

	it('says what went wrong with a folder', async () => {
		const fail = () => Promise.reject(new Error('no access'));
		screen = new SettingsScreen(sql, {
			...commands,
			backupStatus: fail,
			chooseBackupFolder: fail,
			removeBackupFolder: fail,
			chooseBackup: fail
		});
		await screen.refreshBackups();
		expect(screen.backupError).toBe('The backup folders could not be read.');
		await screen.chooseFolder(1);
		expect(screen.backupError).toBe('The folder could not be saved. Nothing was changed.');
		await screen.removeFolder(1);
		expect(screen.backupError).toBe('The folder could not be removed. Nothing was changed.');
		await screen.pickBackup();
		expect(screen.backupError).toBe('The backup could not be opened. Nothing was changed.');
	});

	it('picks a backup, cancels, and restores it', async () => {
		await screen.pickBackup();
		expect(screen.restoreFrom).toBe('2026-12-11-160500');
		screen.cancelRestore();
		expect(screen.restoreFrom).toBeNull();

		await screen.pickBackup();
		let reopened = 0;
		await screen.restore(() => {
			reopened += 1;
		});
		expect(reopened).toBe(1);
		expect(screen.restoring).toBe(false);
		expect(screen.backupError).toBe('');
	});

	it('explains a refused restore and closes the question', async () => {
		screen = new SettingsScreen(sql, {
			...commands,
			restoreBackup: () =>
				Promise.reject(Object.assign(new Error('newer'), { kind: 'newer', detail: 9 }))
		});
		await screen.pickBackup();
		let reopened = 0;
		await screen.restore(() => {
			reopened += 1;
		});
		expect(reopened).toBe(0);
		expect(screen.restoreFrom).toBeNull();
		expect(screen.restoring).toBe(false);
		expect(screen.backupError).toBe(
			'This backup is from a newer version of Friendly Ledger. Update the app first. Nothing was changed.'
		);
	});
});

describe('SettingsScreen updates', () => {
	it('says what the check found', async () => {
		await screen.checkUpdates(() => Promise.resolve('9.9.9'));
		expect(screen.updateResult).toEqual({ ok: true, text: 'Version 9.9.9 is ready.' });
		await screen.checkUpdates(() => Promise.resolve(null));
		expect(screen.updateResult).toEqual({ ok: true, text: 'You have the newest version.' });
		await screen.checkUpdates(() => Promise.reject(new Error('offline')));
		expect(screen.updateResult).toEqual({
			ok: false,
			text: 'The app could not check for updates. Check your internet connection and try again.'
		});
		expect(screen.checking).toBe(false);
	});
});
