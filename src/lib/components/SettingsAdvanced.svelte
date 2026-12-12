<script lang="ts">
	// The "Advanced" part of Settings: chart of accounts, PayPal subscriptions and PayPal types
	// (docs/screens/settings.md).
	import type { SettingsView } from '#lib/db/reference.ts';
	import type { SettingsScreen } from '#lib/screens/settings.svelte.ts';
	import SaveResult from './SaveResult.svelte';

	interface Props {
		screen: SettingsScreen;
		view: SettingsView;
		/** "Open in PayPal": opens the subscription in the browser. */
		onopen: (subscriptionId: string) => void;
	}

	let { screen, view, onopen }: Props = $props();

	const letterRoles: Record<string, string> = {
		contribution: 'Contribution',
		contribution_org: 'Contribution from an organization',
		value: 'Value, stated on the letter',
		none: 'Not on letters'
	};

	const typeRoles: Record<string, string> = {
		income: 'Income',
		refund: 'Refund',
		not_money_in: 'Not money in'
	};
</script>

<details class="advanced">
	<summary><h2>Advanced</h2></summary>
	<p class="muted">Set up once for Western Friend. You will rarely need to change these.</p>
	<section class="card" aria-labelledby="accounts-heading">
		<h3 id="accounts-heading">Chart of accounts</h3>
		<p class="muted">
			The letter role decides how an account appears on letters. The class is the second label on
			each split line. The code and the letter role of an account cannot be changed here.
		</p>
		<table class="list">
			<thead>
				<tr>
					<th scope="col">Code</th>
					<th scope="col">Name</th>
					<th scope="col">Letter role</th>
					<th scope="col">Default class</th>
				</tr>
			</thead>
			<tbody>
				{#each screen.incomeAccounts as account (account.code)}
					<tr>
						<td>{account.code}</td>
						<td>
							<input
								type="text"
								class="wide"
								aria-label="Name of account {account.code}"
								value={account.name}
								onchange={(event) => {
									void screen.saveAccountField(account, event.currentTarget, 'name');
								}}
							/>
						</td>
						<td>
							{letterRoles[account.letterRole] ?? account.letterRole}
						</td>
						<td>
							<select
								aria-label="Default class of account {account.code}"
								value={account.defaultClass ?? ''}
								onchange={(event) => {
									void screen.saveAccountField(account, event.currentTarget, 'defaultClass');
								}}
							>
								<option value="">None</option>
								{#each view.classes as entry (entry.code)}
									<option value={entry.code}>{entry.name}</option>
								{/each}
							</select>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<dl class="after-table">
			{#each screen.accountChoices as choice (choice.key)}
				<dt><label for={choice.key}>{choice.label}</label></dt>
				<dd>
					<select
						id={choice.key}
						value={view.values[choice.key] ?? ''}
						onchange={(event) => {
							void screen.saveAccountChoice(choice.key, event.currentTarget);
						}}
					>
						{#each choice.accounts as account (account.code)}
							<option value={account.code}>{account.code} · {account.name}</option>
						{/each}
					</select>
					{#if choice.help}
						<span class="muted help">{choice.help}</span>
					{/if}
				</dd>
			{/each}
			<dt>Classes</dt>
			<dd>{view.classes.map((entry) => entry.name).join(', ')}</dd>
		</dl>
		<SaveResult result={screen.status?.section === 'accounts' ? screen.status : null} />
	</section>

	<section class="card" aria-labelledby="subscriptions-heading">
		<h3 id="subscriptions-heading">PayPal subscriptions</h3>
		<p class="muted">
			The PayPal file shows each subscriber's ID, not the plan. A subscription ID is linked when you
			confirm one of its payments with a plan. Renewals then match automatically.
		</p>
		{#if view.subscriptionLinks.length === 0}
			<p>No subscription is linked to a plan yet.</p>
		{:else}
			<table class="list">
				<thead>
					<tr>
						<th scope="col">Subscription ID</th>
						<th scope="col">Donor</th>
						<th scope="col">Plan</th>
						<th scope="col"><span class="visually-hidden">PayPal</span></th>
					</tr>
				</thead>
				<tbody>
					{#each view.subscriptionLinks as link (link.subscriptionId)}
						<tr>
							<td>{link.subscriptionId}</td>
							<td>{link.donorName ?? 'No donor'}</td>
							<td>{link.planName}</td>
							<td>
								<button
									type="button"
									class="button quiet"
									onclick={() => {
										onopen(link.subscriptionId);
									}}
								>
									Open in PayPal ↗
								</button>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>

	<section class="card" aria-labelledby="types-heading">
		<h3 id="types-heading">PayPal types</h3>
		<p class="muted">
			What each value of the Description column means. "Not yet (a guess)" marks a value that has
			not been seen in a real PayPal file.
		</p>
		<table class="list">
			<thead>
				<tr>
					<th scope="col">Description in the PayPal file</th>
					<th scope="col">Meaning</th>
					<th scope="col">Seen in a real file</th>
				</tr>
			</thead>
			<tbody>
				{#each view.paypalTypes as type (type.description)}
					<tr>
						<td>{type.description}</td>
						<td>{typeRoles[type.role] ?? type.role}</td>
						<td>{type.confirmed ? 'Yes' : 'Not yet (a guess)'}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
</details>

<style>
	/* The same layout as the rest of Settings (src/routes/settings/+page.svelte). */
	.card,
	.advanced {
		max-width: 860px;
	}

	.advanced {
		margin-top: 24px;
	}

	.advanced summary {
		padding: 8px 0;
		cursor: pointer;
	}

	.advanced summary h2 {
		display: inline;
		margin: 0;
	}

	.advanced h3 {
		margin: 0 0 8px;
		font-size: 17px;
	}

	dl {
		display: grid;
		grid-template-columns: minmax(180px, 280px) minmax(0, 1fr);
		gap: 8px 20px;
		margin: 0;
	}

	dl.after-table {
		margin-top: 16px;
	}

	dl {
		align-items: baseline;
	}

	dt {
		color: var(--text-muted);
	}

	.wide {
		width: 100%;
		min-width: 240px;
	}

	dd {
		margin: 0;
	}

	.help {
		display: block;
		font-size: 13px;
	}
</style>
