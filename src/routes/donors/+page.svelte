<!-- Donors: every donor, with search, flags and the year's contribution total (docs/screens/donors.md). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import MergeDonorsDialog from '#lib/components/MergeDonorsDialog.svelte';
	import { appSql } from '#lib/db/sql.ts';
	import { formatCents } from '#lib/domain/money.ts';
	import { DonorsScreen } from '#lib/screens/donors.svelte.ts';

	function today(): string {
		const now = new Date();
		const pad = (value: number) => String(value).padStart(2, '0');
		return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	}

	const screen = new DonorsScreen(appSql, today);
	let dialog = $state<HTMLDialogElement | undefined>();

	onMount(() => {
		void screen.load();
	});

	async function compare() {
		if (await screen.compare()) dialog?.showModal();
	}
</script>

{#if screen.failed}
	<h1>Donors</h1>
	<p class="notice error" role="alert">The donors could not be loaded. Nothing was changed.</p>
	<button type="button" class="button secondary" onclick={() => screen.load()}> Try again </button>
{:else if screen.donors === null}
	<h1>Donors</h1>
	<p class="muted" role="status">Loading donors…</p>
{:else}
	<h1>Donors</h1>

	{#if screen.donors.length === 0}
		<p>No donors yet. Donors are added when you import a PayPal file or record checks.</p>
	{:else}
		<label class="search">
			Search by name or email
			<input type="text" bind:value={screen.search} />
		</label>

		<div role="alert">
			{#if screen.error}<p class="notice error">{screen.error}</p>{/if}
		</div>
		<div role="status">
			{#if screen.saved}
				<p class="notice ok">
					<strong>{screen.saved.text}</strong>
					{#if screen.saved.undo}
						<button
							type="button"
							class="link"
							disabled={screen.busy}
							onclick={() => void screen.undo()}
						>
							Undo
						</button>
					{/if}
				</p>
			{/if}
			{#if screen.stale}
				<p class="notice warn">
					The list could not be loaded again. Open Donors again to see the changes.
				</p>
			{/if}
		</div>

		{#if screen.ticked.length > 0}
			<div class="merge-line">
				{#if screen.ticked.length === 1}
					<span>
						{screen.tickedNames[0]} is selected. Select one more donor to merge with.
					</span>
				{:else}
					<span>{screen.tickedNames[0]} and {screen.tickedNames[1]} are selected.</span>
					<button
						type="button"
						class="button"
						disabled={screen.busy}
						onclick={() => void compare()}
					>
						Compare and merge
					</button>
				{/if}
				<button
					type="button"
					class="link"
					onclick={() => {
						screen.clear();
					}}
				>
					Clear
				</button>
			</div>
		{/if}

		{#if screen.shown.length === 0}
			<p role="status">No donor matches "{screen.search.trim()}".</p>
		{:else}
			<table class="list">
				<thead>
					<tr>
						<th scope="col"><span class="visually-hidden">Select</span></th>
						<th scope="col">Donor</th>
						<th scope="col">Notes</th>
						<th scope="col" class="amount">{screen.year} contributions</th>
					</tr>
				</thead>
				<tbody>
					{#each screen.shown as donor (donor.id)}
						<tr>
							<td class="select">
								<input
									type="checkbox"
									aria-label="Select {donor.name} to merge"
									checked={screen.ticked.includes(donor.id)}
									disabled={screen.ticked.length === 2 && !screen.ticked.includes(donor.id)}
									onchange={() => {
										screen.toggle(donor.id);
									}}
								/>
							</td>
							<td>
								<a href={resolve('/donors/[donor]', { donor: String(donor.id) })}>
									{donor.name}
								</a>
								{#if donor.emails[0]}<div class="muted small">{donor.emails[0]}</div>{/if}
							</td>
							<td>
								<div class="flags">
									{#if donor.noAddress}<span class="flag">No address</span>{/if}
									{#if donor.possibleMatch}<span class="flag warn">Possible match</span>{/if}
								</div>
							</td>
							<td class="amount">{formatCents(donor.totalCents)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	{/if}
	<MergeDonorsDialog {screen} bind:dialog />
{/if}

<style>
	.select {
		width: 1%;
	}
	.merge-line {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: center;
		margin: 0 0 12px;
	}
	.small {
		font-size: 13px;
	}
	.flags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.flag {
		padding: 2px 10px;
		font-size: 13px;
		white-space: nowrap;
		color: var(--text-muted);
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 999px;
	}
	.flag.warn {
		color: var(--warn-text);
		background: var(--warn-bg);
		border-color: transparent;
	}
	.search {
		display: flex;
		flex-direction: column;
		gap: 4px;
		max-width: 360px;
		margin: 8px 0 16px;
	}
</style>
