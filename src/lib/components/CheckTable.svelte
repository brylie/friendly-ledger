<script lang="ts">
	// The checks of one deposit on Record checks, a row for each check (docs/screens/checks.md).
	import { tick } from 'svelte';
	import { SPLIT, whoQuestion } from '#lib/domain/checks.ts';
	import { OTHER, type ChecksScreen } from '#lib/screens/checks.svelte.ts';

	interface Props {
		screen: ChecksScreen;
	}

	let { screen }: Props = $props();

	async function focusRow(key: number) {
		await tick();
		document.getElementById(`check-date-${key}`)?.focus();
	}

	function addRow() {
		const key = screen.addRow();
		if (key !== null) void focusRow(key);
	}

	// Enter moves to the next row, and adds one after the last row.
	function onRowKey(event: KeyboardEvent, index: number) {
		if (event.key !== 'Enter' || !screen.draft) return;
		if (event.target instanceof HTMLButtonElement) return;
		event.preventDefault();
		const next = screen.draft.rows[index + 1];
		if (next) void focusRow(next.key);
		else addRow();
	}
</script>

{#if screen.draft}
	<section class="card checks" aria-label="Checks">
		<table class="list">
			<thead>
				<tr>
					<th scope="col">Date on the check</th>
					<th scope="col">Check no.</th>
					<th scope="col">Name on the check</th>
					<th scope="col" class="amount">Amount</th>
					<th scope="col">What it was for</th>
					<th scope="col"><span class="visually-hidden">Remove</span></th>
				</tr>
			</thead>
			<tbody>
				{#each screen.draft.rows as row, index (row.key)}
					{@const state = screen.read[index]}
					{@const position = index + 1}
					<tr
						onkeydown={(event) => {
							onRowKey(event, index);
						}}
					>
						<td>
							<input
								id={`check-date-${row.key}`}
								type="date"
								class={['date', { empty: screen.looksEmpty(`row-${row.key}`, row.date) }]}
								onblur={(event) => {
									screen.noteHalfTyped(`row-${row.key}`, event.currentTarget.validity.badInput);
								}}
								aria-label={`Check ${position}: date on the check`}
								bind:value={row.date}
							/>
						</td>
						<td>
							<input
								type="text"
								class="number"
								aria-label={`Check ${position}: check number`}
								bind:value={row.number}
							/>
						</td>
						<td>
							<span class="donor">
								<input
									type="text"
									list="donor-names"
									placeholder="Start typing a name"
									aria-label={`Check ${position}: name on the check`}
									bind:value={row.donor}
									oninput={() => {
										// Another name is another donor: the earlier choice no longer holds.
										row.donorChoice = '';
									}}
								/>
								{#if screen.donorTag(row) !== ''}
									<span class={['tag', { known: screen.donorTag(row) !== 'New donor' }]}>
										{screen.donorTag(row)}
									</span>
								{/if}
							</span>
						</td>
						<td class="amount">
							<input
								type="text"
								class="money"
								inputmode="decimal"
								placeholder="0.00"
								aria-label={`Check ${position}: amount`}
								bind:value={row.amount}
							/>
						</td>
						<td>
							<select
								aria-label={`Check ${position}: what it was for`}
								value={screen.useOf(row)}
								onchange={(event) => {
									screen.pickUse(row, event.currentTarget.value);
								}}
							>
								<option value="">Choose…</option>
								{#each screen.choices?.uses ?? [] as use (use.code)}
									<option value={use.code}>{use.label}</option>
								{/each}
								<option value={OTHER}>Other account…</option>
								<option value={SPLIT}>Split… (decide in Categorize)</option>
							</select>
							{#if row.other}
								<select
									class="other"
									aria-label={`Check ${position}: account`}
									bind:value={row.accountCode}
								>
									<option value="">Choose an account</option>
									{#each screen.choices?.accounts ?? [] as account (account.code)}
										<option value={account.code}>{account.code} · {account.name}</option>
									{/each}
								</select>
							{:else if screen.accountLine(row) !== ''}
								<span class="muted account">{screen.accountLine(row)}</span>
							{/if}
						</td>
						<td>
							<button
								type="button"
								class="button quiet"
								aria-label={`Remove check ${position}`}
								onclick={() => {
									screen.removeRow(row.key);
								}}
							>
								Remove
							</button>
						</td>
					</tr>
					{#if screen.sameName(row.donor).length > 1}
						{@const namesakes = screen.sameName(row.donor)}
						<tr class={['who', { open: row.donorChoice === '' }]}>
							<td colspan="6">
								<fieldset>
									<legend>{whoQuestion(row.donor, namesakes.length)}</legend>
									{#each namesakes as donor (donor.id)}
										<label>
											<input
												type="radio"
												name={`who-${row.key}`}
												value={String(donor.id)}
												bind:group={row.donorChoice}
											/>
											{donor.name}
											<span class="muted">{donor.hint}</span>
										</label>
									{/each}
									<label>
										<input
											type="radio"
											name={`who-${row.key}`}
											value="new"
											bind:group={row.donorChoice}
										/>
										A new donor
									</label>
								</fieldset>
							</td>
						</tr>
					{/if}
					{#if screen.repeats[index]}
						<tr class="row-note">
							<td colspan="6">⚠ Check {position}: {screen.repeats[index]}</td>
						</tr>
					{/if}
					{#if state?.kind === 'error' && state.who === undefined}
						<tr class="row-error">
							<td colspan="6">⚠ Check {position}: {state.message}</td>
						</tr>
					{/if}
				{/each}
			</tbody>
		</table>
		<datalist id="donor-names">
			{#each screen.donorNames as name (name)}
				<option value={name}></option>
			{/each}
		</datalist>
		<button type="button" class="button secondary add" onclick={addRow}>Add a check</button>
	</section>
{/if}

<style>
	input.money {
		text-align: right;
	}

	/* An empty date field in the app's WebKit shows today's date in gray, which reads as a
	   date already entered. Hide it until the field has focus, so an empty field looks empty. */
	input.empty:not(:focus),
	input.empty:not(:focus)::-webkit-datetime-edit,
	input.empty:not(:focus)::-webkit-datetime-edit-month-field,
	input.empty:not(:focus)::-webkit-datetime-edit-day-field,
	input.empty:not(:focus)::-webkit-datetime-edit-year-field,
	input.empty:not(:focus)::-webkit-datetime-edit-text {
		color: transparent;
		-webkit-text-fill-color: transparent;
	}

	.checks {
		padding: 0 0 14px;
		overflow: hidden;
	}

	.checks td {
		vertical-align: middle;
	}

	.checks input,
	.checks select {
		width: 100%;
		box-sizing: border-box;
	}

	.checks input.date {
		width: 150px;
	}

	.checks input.number {
		width: 90px;
	}

	.checks input.money {
		width: 120px;
	}

	.donor {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.account {
		display: block;
		margin-top: 3px;
		font-size: 12px;
	}

	.other {
		margin-top: 6px;
	}

	.who td {
		padding-top: 0;
	}

	.who fieldset {
		display: grid;
		gap: 8px;
		margin: 0;
		padding: 12px 14px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
	}

	.who.open fieldset {
		background: var(--warn-bg);
		border-color: transparent;
	}

	.who legend {
		float: left;
		padding: 0;
		font-weight: 600;
	}

	.who.open legend {
		color: var(--warn-text);
	}

	.who label {
		display: flex;
		gap: 10px;
		align-items: center;
		clear: both;
	}

	.checks .who input {
		width: auto;
	}

	.tag {
		flex: none;
		padding: 1px 8px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 600;
		background: var(--accent-soft);
		color: var(--accent-text);
	}

	.tag.known {
		background: var(--ok-bg);
		color: var(--ok-text);
	}

	.row-error td {
		padding-top: 0;
		color: var(--warn-text);
		background: var(--warn-bg);
	}

	/* A note, not a block: no background, so it does not read like a row message to fix. */
	.row-note td {
		padding-top: 0;
		color: var(--warn-text);
	}

	.add {
		margin: 14px 0 0 16px;
	}
</style>
