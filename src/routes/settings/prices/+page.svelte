<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { appSql } from '#lib/db/sql.ts';
	import { formatDate } from '#lib/domain/import-plan.ts';
	import { badge, groups, parts, PricesScreen, shown } from '#lib/screens/prices.svelte.ts';

	/** Today on this Mac, YYYY-MM-DD. "Changes start on" starts here (docs/decisions/D73.md). */
	function today(): string {
		const now = new Date();
		const pad = (part: number) => String(part).padStart(2, '0');
		return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	}

	const screen = new PricesScreen(appSql, today);

	onMount(() => {
		void screen.load();
	});
</script>

<p class="crumb"><a href={resolve('/settings')}>Settings</a> › Price list</p>

{#if screen.failed}
	<h1>Price list</h1>
	<p class="notice error" role="alert">
		The database could not be read. Close the app and open it again.
	</p>
{:else if screen.list}
	{@const list = screen.list}
	<h1>Price list</h1>
	<p class="notice">
		<strong>Why two numbers?</strong> The price is what the subscriber pays. The value is what the subscription
		is worth. When someone pays more than the value, the rest is a contribution they can deduct. A Patron
		subscription works this way: it is a Basic subscription plus a contribution.
	</p>
	<p class="muted">
		Changes save automatically. They apply to new imports and to payments you haven't confirmed yet.
	</p>

	<div class="start">
		<label>
			Changes start on
			<input
				type="date"
				value={list.date}
				onchange={(event) => {
					void screen.chooseDay(event.currentTarget);
				}}
			/>
		</label>
		<p class="muted">
			If the new prices started earlier, for example on the website, choose that day.
		</p>
		{#if screen.dayRefused}
			<p class="notice error" role="alert">Choose a day for the change.</p>
		{/if}
	</div>

	<section class="card" aria-labelledby="prices-heading">
		<h2 id="prices-heading">Plans</h2>
		<p class="muted">
			The price is always the value plus the contribution. Name: write it so it fits in a sentence,
			for example: the ___ price.
		</p>
		<table class="list plans">
			<thead>
				<tr>
					<th scope="col">Plan</th>
					{#each parts as column (column.part)}
						<th scope="col" class="amount">{column.label}</th>
					{/each}
					<th scope="col">On the letter</th>
				</tr>
			</thead>
			{#each groups as group (group.kind)}
				{@const rows = list.prices.filter((row) => row.kind === group.kind)}
				{#if rows.length > 0}
					<tbody>
						<tr class="group">
							<th scope="colgroup" colspan="5">{group.title}</th>
						</tr>
						{#each rows as row (row.planId)}
							<tr>
								<td>
									<input
										type="text"
										class="short"
										aria-label="Name of {row.planName}"
										value={row.shortName}
										onchange={(event) => {
											void screen.saveShortName(row, event.currentTarget);
										}}
									/>
									<span class="muted paypal">PayPal: {row.planName}</span>
									{#if screen.showsDescription(row)}
										<label class="received">
											<span>On the letter: you received</span>
											<input
												type="text"
												placeholder="a one-year … subscription to Western Friend"
												value={row.letterDescription ?? ''}
												onchange={(event) => {
													void screen.saveDescription(row, event.currentTarget);
												}}
											/>
										</label>
									{/if}
								</td>
								{#each parts as column (column.part)}
									<td class="amount">
										<input
											type="text"
											inputmode="decimal"
											class="money"
											aria-label="{column.label} of {row.shortName}"
											value={shown(row, column.part)}
											disabled={row.priceCents === null && column.part !== 'price'}
											onchange={(event) => {
												void screen.savePart(row, column.part, event.currentTarget);
											}}
										/>
										{#if column.part === 'price' && row.validFrom}
											<span class="muted since">Since {formatDate(row.validFrom)}</span>
										{/if}
									</td>
								{/each}
								<td><span class="badge">{badge(row)}</span></td>
							</tr>
							{#if screen.saved?.planId === row.planId}
								<tr class="result">
									<td colspan="5">
										<p class={['notice', screen.saved.ok ? 'ok' : 'error']}>{screen.saved.text}</p>
									</td>
								</tr>
							{/if}
						{/each}
					</tbody>
				{/if}
			{/each}
		</table>
		<!-- The message under the row, repeated here for a screen reader. -->
		<div role="status" class="visually-hidden">{screen.saved?.text ?? ''}</div>
	</section>
{:else}
	<h1>Price list</h1>
	<p class="muted">Loading…</p>
{/if}

<style>
	.short {
		width: 100%;
		min-width: 340px;
	}

	.start {
		margin: 16px 0;
	}

	.start label {
		display: flex;
		gap: 8px;
		align-items: center;
	}

	.start p {
		margin: 4px 0 0;
		font-size: 13px;
	}

	.since {
		display: block;
		margin-top: 2px;
		font-size: 12px;
		white-space: nowrap;
	}

	.paypal {
		display: block;
		margin-top: 2px;
		font-size: 12px;
	}

	.received {
		display: grid;
		gap: 2px;
		margin-top: 8px;
		font-size: 12px;
		color: var(--text-muted);
	}

	.received input {
		width: 100%;
		font-size: 14px;
	}

	.money {
		width: 96px;
		text-align: right;
	}

	.money:disabled {
		background: var(--surface-2);
		border-color: var(--border);
	}

	.plans td {
		vertical-align: top;
	}

	.plans .group th {
		padding-top: 16px;
		color: var(--text);
		background: transparent;
	}

	.badge {
		display: inline-block;
		padding: 4px 10px;
		font-size: 13px;
		white-space: nowrap;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: 999px;
	}

	.result td {
		padding-top: 0;
	}

	.result .notice {
		margin: 0;
	}

	.crumb {
		margin: 0 0 6px;
		font-size: 13px;
	}

	.card,
	.notice {
		max-width: 980px;
	}

	h1 + .notice {
		margin-top: 12px;
	}
</style>
