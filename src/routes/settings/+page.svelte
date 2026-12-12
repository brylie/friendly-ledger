<script lang="ts">
	import { openUrl } from '@tauri-apps/plugin-opener';
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { appearance, saveAppearance } from '#lib/appearance.svelte.ts';
	import SaveResult from '#lib/components/SaveResult.svelte';
	import SettingsAdvanced from '#lib/components/SettingsAdvanced.svelte';
	import { appSql } from '#lib/db/sql.ts';
	import { getVersion } from '@tauri-apps/api/app';
	import { checkForUpdate, update } from '#lib/updates.svelte.ts';
	import type { Appearance } from '#lib/domain/appearance.ts';
	import {
		backupStatus,
		chooseBackup,
		chooseBackupFolder,
		removeBackupFolder,
		restoreBackup
	} from '#lib/backups.ts';
	import { folderLine, formatStamp } from '#lib/domain/backups.ts';
	import {
		letterFields,
		organizationFields,
		SettingsScreen
	} from '#lib/screens/settings.svelte.ts';

	const screen = new SettingsScreen(appSql, {
		backupStatus,
		chooseBackupFolder,
		removeBackupFolder,
		chooseBackup,
		restoreBackup
	});

	const appearanceOptions: { value: Appearance; label: string }[] = [
		{ value: 'dark', label: 'Dark' },
		{ value: 'light', label: 'Light' },
		{ value: 'system', label: 'Match macOS' }
	];

	/** The version she has (D77). */
	let version = $state('');

	// Kept out of the markup: the prose check reads addresses there as text for the editor.
	const SUBSCRIPTION_URL = 'https://www.paypal.com/billing/subscriptions/';

	onMount(async () => {
		await screen.load();
		// "Open Settings" on Home's backup notice links to #backups. The section only exists once
		// the settings are loaded, after the browser's own jump to the anchor, so scroll here.
		// Before the backup status is read, so a slow read never moves her after she scrolled.
		if (location.hash === '#backups') {
			await tick();
			document.getElementById('backups')?.scrollIntoView();
		}
		await screen.refreshBackups();
		version = await getVersion();
	});

	/** The version that is ready, or null when she has the newest. */
	async function checkUpdate(): Promise<string | null> {
		return (await checkForUpdate()) ? (update.found?.version ?? '') : null;
	}

	/** A full load after a restore, so the database is opened again, on Home. */
	function reopen() {
		location.replace(resolve('/'));
	}

	function plural(count: number, one: string, many: string): string {
		return `${count} ${count === 1 ? one : many}`;
	}
</script>

<h1>Settings</h1>
<p class="muted intro">
	Changes save automatically. They apply to new imports and to payments you haven't confirmed yet.
</p>

<section class="card" aria-labelledby="appearance-heading">
	<h2 id="appearance-heading">Appearance</h2>
	<fieldset>
		<legend>Choose how the app looks. Letters are always printed dark on white.</legend>
		{#each appearanceOptions as option (option.value)}
			<label>
				<input
					type="radio"
					name="appearance"
					value={option.value}
					checked={appearance.value === option.value}
					onchange={() => screen.chooseAppearance(option.value, saveAppearance)}
				/>
				{option.label}
			</label>
		{/each}
	</fieldset>
	<p role="status" class="status-error">{screen.appearanceError}</p>
</section>

{#if screen.failed}
	<p class="notice error" role="alert">
		The database could not be read. Close the app and open it again.
	</p>
{:else if screen.view}
	{@const view = screen.view}
	<section class="card" aria-labelledby="organization-heading">
		<h2 id="organization-heading">Organization</h2>
		<dl>
			{#each organizationFields as field (field.key)}
				<dt><label for={field.key}>{field.label}</label></dt>
				<dd>
					<input
						id={field.key}
						type="text"
						value={view.values[field.key] ?? ''}
						onchange={(event) => {
							void screen.saveText('organization', field.key, event.currentTarget);
						}}
					/>
				</dd>
			{/each}
			<dt>Time zone for payment dates</dt>
			<dd>
				{view.values.time_zone ?? 'Not set'}
				<span class="muted help">
					PayPal reports Pacific time. A payment at 11 pm on December 31 counts in that year.
				</span>
			</dd>
		</dl>
		<SaveResult result={screen.status?.section === 'organization' ? screen.status : null} />
	</section>

	<section class="card" aria-labelledby="letters-heading">
		<h2 id="letters-heading">Letters</h2>
		<p class="muted">
			A letter uses these values until it is marked as sent. A sent letter does not change.
		</p>
		<dl>
			{#each letterFields as field (field.key)}
				<dt><label for={field.key}>{field.label}</label></dt>
				<dd>
					<input
						id={field.key}
						type="text"
						value={view.values[field.key] ?? ''}
						onchange={(event) => {
							void screen.saveText('letters', field.key, event.currentTarget);
						}}
					/>
				</dd>
			{/each}
		</dl>
		<SaveResult result={screen.status?.section === 'letters' ? screen.status : null} />
	</section>

	<section class="card" aria-labelledby="plans-heading">
		<h2 id="plans-heading">Plans and prices</h2>
		<p>
			{plural(view.planCounts.subscription, 'subscription plan', 'subscription plans')} and
			{plural(
				view.planCounts.recurringDonation,
				'monthly donation plan',
				'monthly donation plans'
			)}.
		</p>
		<a class="button secondary" href={resolve('/settings/prices')}>Open price list</a>
	</section>

	<section class="card" id="backups" aria-labelledby="backups-heading">
		<h2 id="backups-heading">Backups</h2>
		<p class="muted">
			A copy of your records is made before each import and when you close the app. Choose an
			external drive and a folder in iCloud Drive, so your records survive a lost or broken laptop.
		</p>
		<dl>
			{#each [1, 2] as slot (slot)}
				{@const folder = screen.backups?.find((folder) => folder.slot === slot)}
				<dt>Backup folder {slot}</dt>
				<dd class="folder">
					<span>
						{folder ? folder.path : 'Not chosen'}
						{#if folder}
							<span class="help muted">{folderLine(folder)}</span>
						{/if}
					</span>
					<span class="actions">
						<button
							type="button"
							class="button secondary"
							onclick={() => screen.chooseFolder(slot)}
						>
							Choose folder…
						</button>
						{#if folder}
							<button
								type="button"
								class="button secondary"
								onclick={() => screen.removeFolder(slot)}
							>
								Remove
							</button>
						{/if}
					</span>
				</dd>
			{/each}
		</dl>
		{#if screen.restoreFrom}
			<div class="notice">
				<p>
					Backup from {formatStamp(screen.restoreFrom)} (the time the file was saved). Restoring replaces
					all your records with the ones in this backup. Your records as they are now are kept as a backup
					first.
				</p>
				<span class="actions">
					<button
						type="button"
						class="button"
						disabled={screen.restoring}
						onclick={() => screen.restore(reopen)}
					>
						Restore and reopen
					</button>
					<button
						type="button"
						class="button secondary"
						disabled={screen.restoring}
						onclick={() => {
							screen.cancelRestore();
						}}
					>
						Cancel
					</button>
				</span>
			</div>
		{:else}
			<button type="button" class="button secondary" onclick={() => screen.pickBackup()}>
				Restore from a backup…
			</button>
		{/if}
		<SaveResult result={screen.backupError ? { ok: false, text: screen.backupError } : null} />
	</section>

	<section class="card" aria-labelledby="updates-heading">
		<h2 id="updates-heading">Updates</h2>
		{#if version}
			<p>You have version {version}.</p>
		{/if}
		<button
			type="button"
			class="button secondary"
			disabled={screen.checking}
			onclick={() => screen.checkUpdates(checkUpdate)}
		>
			{screen.checking ? 'Checking…' : 'Check for updates'}
		</button>
		<SaveResult result={screen.updateResult} />
	</section>

	<SettingsAdvanced
		{screen}
		{view}
		onopen={(subscriptionId: string) => {
			void openUrl(`${SUBSCRIPTION_URL}${encodeURIComponent(subscriptionId)}`);
		}}
	/>
{:else}
	<p class="muted">Loading…</p>
{/if}

<style>
	.intro {
		margin: 0 0 20px;
	}

	.card {
		max-width: 860px;
	}

	dl {
		display: grid;
		grid-template-columns: minmax(180px, 280px) minmax(0, 1fr);
		gap: 8px 20px;
		margin: 0;
	}

	dl {
		align-items: baseline;
	}

	dt {
		color: var(--text-muted);
	}

	dd input[type='text'] {
		width: 100%;
		max-width: 420px;
	}

	dd {
		margin: 0;
	}

	.help {
		display: block;
		font-size: 13px;
	}

	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
		display: grid;
		gap: 6px;
	}

	legend {
		padding: 0;
		margin-bottom: 8px;
		color: var(--text-muted);
	}

	input[type='radio'] {
		accent-color: var(--accent);
	}

	.folder {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 16px;
		justify-content: space-between;
		align-items: center;
		overflow-wrap: anywhere;
	}

	.actions {
		display: flex;
		gap: 8px;
	}

	.status-error {
		margin: 0;
		color: var(--error-text);
	}
</style>
