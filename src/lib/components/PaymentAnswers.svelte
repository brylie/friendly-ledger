<script lang="ts">
	import { draft, type DraftLine } from '#lib/components/draft-line.ts';
	import type { Choices, PaymentLine, PaymentView } from '#lib/db/categorize-read.ts';
	import { accountsText, letterText, OTHER, type Answer } from '#lib/domain/answers.ts';
	import { formatCents } from '#lib/domain/money.ts';
	import type { SplitCheck } from '#lib/domain/suggestions.ts';

	// The answers of the Categorize editor and the split editor of "Something else…"
	// (docs/screens/categorize.md). PaymentEditor owns the values; this is their view.
	interface Props {
		payment: PaymentView;
		choices: Choices;
		answers: Answer[];
		readOnly: string | null;
		/** null: a payment in another currency. */
		total: number | null;
		firstPick: string | null;
		firstName: string;
		chosenLines: PaymentLine[];
		splitOk: boolean;
		parsed: (number | null)[];
		amountsOk: boolean;
		check: SplitCheck;
		pick: string | null;
		lines: DraftLine[];
		edited: boolean;
	}

	let {
		payment,
		choices,
		answers,
		readOnly,
		total,
		firstPick,
		firstName,
		chosenLines,
		splitOk,
		parsed,
		amountsOk,
		check,
		pick = $bindable(),
		lines = $bindable(),
		edited = $bindable()
	}: Props = $props();

	function choose(id: string) {
		if (id === OTHER && pick !== OTHER) {
			// Start from the answer chosen before, so a small change is not typed from nothing.
			const before = answers.find((answer) => answer.id === pick);
			if (before) {
				lines = before.lines.map((line) => draft(line, 'user'));
				edited = true;
			}
			if (lines.length === 0) addLine();
		}
		pick = id;
	}

	function account(code: string) {
		return choices.accounts.find((entry) => entry.code === code);
	}
	/** The accounts of the split editor: expense accounts for a payment out, income otherwise. */
	const menuAccounts = $derived(
		choices.accounts.filter((entry) => entry.kind === (payment.paymentOut ? 'expense' : 'income'))
	);

	function addLine() {
		const code = payment.paymentOut ? (menuAccounts[0]?.code ?? '') : choices.contributionAccount;
		lines.push(
			draft(
				{
					accountCode: code,
					classCode: account(code)?.defaultClass ?? null,
					amountCents: lines.length > 0 && amountsOk ? check.remainingCents : (total ?? 0)
				},
				'user'
			)
		);
		edited = true;
	}

	function removeLine(key: number) {
		lines = lines.filter((line) => line.key !== key);
		edited = true;
	}

	function changeAccount(line: DraftLine) {
		line.classCode = account(line.accountCode)?.defaultClass ?? '';
		edited = true;
	}
</script>

<fieldset class="answers" disabled={readOnly !== null}>
	<legend class="visually-hidden">What the payment was for</legend>
	{#each answers as answer (answer.id)}
		{@const onLetter = letterText(answer.lines, choices.accounts, firstName)}
		<label class={['answer', { chosen: pick === answer.id }]}>
			<input
				type="radio"
				name="answer"
				value={answer.id}
				checked={pick === answer.id}
				onchange={() => {
					choose(answer.id);
				}}
			/>
			<span class="what">
				<span class="title">
					{answer.title}
					{#if payment.status === 'suggested' && answer.id === firstPick}
						<span class="badge">Suggested</span>
					{/if}
				</span>
				<span class="muted small">{accountsText(answer.lines, choices.accounts)}</span>
			</span>
			<span class={['effect', { none: onLetter === 'Not on a letter' }]}>{onLetter}</span>
		</label>
	{/each}
	<label class={['answer', { chosen: pick === OTHER }]}>
		<input
			type="radio"
			name="answer"
			value={OTHER}
			checked={pick === OTHER}
			onchange={() => {
				choose(OTHER);
			}}
		/>
		<span class="what">
			<span class="title">Something else…</span>
			<span class="muted small">Split it across accounts yourself</span>
		</span>
		<span class="effect">
			{pick === OTHER && splitOk ? letterText(chosenLines, choices.accounts, firstName) : ''}
		</span>
	</label>
</fieldset>

{#if pick === OTHER}
	<div class="split">
		<table class="list lines">
			<thead>
				<tr>
					<th scope="col">Account</th>
					<th scope="col">Class</th>
					<th scope="col" class="amount">Amount</th>
					<th scope="col"><span class="visually-hidden">Remove</span></th>
				</tr>
			</thead>
			<tbody>
				{#each lines as line, index (line.key)}
					<tr>
						<td>
							<select
								aria-label="Account of line {index + 1}"
								bind:value={line.accountCode}
								disabled={readOnly !== null}
								onchange={() => {
									changeAccount(line);
								}}
							>
								{#each menuAccounts as entry (entry.code)}
									<option value={entry.code}>{entry.code} · {entry.name}</option>
								{/each}
							</select>
						</td>
						<td>
							<select
								aria-label="Class of line {index + 1}"
								bind:value={line.classCode}
								disabled={readOnly !== null}
								onchange={() => {
									edited = true;
								}}
							>
								<option value="">No class</option>
								{#each choices.classes as entry (entry.code)}
									<option value={entry.code}>{entry.name}</option>
								{/each}
							</select>
						</td>
						<td class="amount">
							<input
								type="text"
								inputmode="decimal"
								aria-label="Amount of line {index + 1}"
								aria-invalid={parsed[index] === null}
								bind:value={line.amount}
								disabled={readOnly !== null}
								oninput={() => {
									edited = true;
								}}
							/>
						</td>
						<td>
							{#if readOnly === null}
								<button
									type="button"
									class="button quiet"
									aria-label="Remove line {index + 1}"
									onclick={() => {
										removeLine(line.key);
									}}
								>
									Remove
								</button>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
		{#if readOnly === null}
			<div class="split-foot">
				<button type="button" class="button quiet" onclick={addLine}>+ Add a line</button>
				<div role="status">
					{#if !amountsOk}
						<p class="notice error">
							⚠ An amount is not a number with at most two decimals, such as 45.00.
						</p>
					{:else if check.message}
						<p class="notice error">
							⚠ Left to assign: {formatCents(check.remainingCents)}. {check.message}. Add a line for
							the rest, or choose another answer above.
						</p>
					{:else}
						<p class="muted small">Left to assign: {formatCents(0)}</p>
					{/if}
				</div>
			</div>
		{/if}
	</div>
{/if}

<style>
	.small {
		font-size: 13px;
	}

	.answers {
		display: grid;
		gap: 8px;
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	.answer {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: 12px;
		align-items: center;
		padding: 12px 16px;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-card);
		cursor: pointer;
	}

	.answer.chosen {
		background: var(--surface-2);
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}

	.answer:has(:focus-visible) {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	.answer input {
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--accent);
	}

	.what {
		display: grid;
		gap: 2px;
	}

	.title {
		font-size: 15px;
		font-weight: 600;
	}

	.badge {
		margin-left: 6px;
		padding: 2px 8px;
		font-size: 12px;
		font-weight: 500;
		color: var(--accent-text);
		background: var(--accent-soft);
		border-radius: 999px;
	}

	.effect {
		font-size: 14px;
		font-weight: 600;
		text-align: right;
	}

	.effect.none {
		font-weight: 400;
		color: var(--text-muted);
	}

	.split {
		margin: 0;
		padding: 12px 14px;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-radius: var(--radius);
	}

	.split-foot {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: center;
		justify-content: space-between;
		margin-top: 8px;
	}

	.split-foot p {
		margin: 0;
	}

	.lines input {
		width: 110px;
		text-align: right;
	}

	.lines input[aria-invalid='true'] {
		border-color: var(--error-text);
	}

	.lines select {
		max-width: 240px;
	}
</style>
