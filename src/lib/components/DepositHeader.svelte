<script lang="ts">
	// The top of one deposit on Record checks: the title, "Deposit date" and "Deposit on bank
	// statement" with its "?" tip (docs/screens/checks.md).
	import { formatDate } from '#lib/domain/import-plan.ts';
	import type { ChecksScreen } from '#lib/screens/checks.svelte.ts';

	interface Props {
		screen: ChecksScreen;
		/** Escape hides the tip of the "?" until the pointer or the focus comes back. */
		tipHidden: boolean;
	}

	let { screen, tipHidden = $bindable() }: Props = $props();

	const EXPECTED_HELP =
		'Type the deposit total from the bank statement, if you have it. The app adds up the checks you enter and compares the two, so a missing check or a typing mistake shows before you save. Without it, the deposit is saved but not compared.';
</script>

{#if screen.draft}
	{@const draft = screen.draft}
	<header class="top">
		<div>
			<h1>Record checks</h1>
			<h2>
				{draft.id === null || draft.depositDate === ''
					? 'New deposit'
					: `Deposit of ${formatDate(draft.depositDate)}`}
			</h2>
			<p class="muted">
				Enter each check from the stack. Tab moves to the next field. Enter adds a new row.
			</p>
		</div>
		<div class="deposit">
			<label>
				Deposit date
				<input
					id="deposit-date"
					type="date"
					class={{ empty: screen.looksEmpty('deposit', draft.depositDate) }}
					onblur={(event) => {
						screen.noteHalfTyped('deposit', event.currentTarget.validity.badInput);
					}}
					bind:value={draft.depositDate}
				/>
			</label>
			<div class="field">
				<span class="field-label">
					<label for="deposit-expected">Deposit on bank statement (optional)</label>
					<span
						class={['help', { hidden: tipHidden }]}
						role="presentation"
						onpointerenter={() => (tipHidden = false)}
					>
						<button
							type="button"
							aria-label="About Deposit on bank statement"
							aria-describedby="expected-help"
							onfocus={() => (tipHidden = false)}
						>
							?
						</button>
						<span id="expected-help" role="tooltip">{EXPECTED_HELP}</span>
					</span>
				</span>
				<input
					id="deposit-expected"
					type="text"
					class="money"
					inputmode="decimal"
					placeholder="0.00"
					aria-describedby="expected-help"
					bind:value={draft.expected}
					aria-invalid={screen.expectedInvalid}
				/>
			</div>
		</div>
	</header>
{/if}

<style>
	.top {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 24px;
		margin-bottom: 18px;
	}

	.top p {
		margin: 4px 0 0;
	}

	.deposit {
		display: flex;
		gap: 12px;
	}

	.deposit label,
	.deposit .field {
		display: grid;
		gap: 4px;
		font-size: 12px;
		font-weight: 600;
		color: var(--text-muted);
	}

	.deposit input {
		padding: 8px 10px;
		font: inherit;
		font-size: 15px;
		color: var(--text);
		background: var(--bg);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius);
	}

	.field-label {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.help {
		position: relative;
	}

	.help button {
		width: 18px;
		height: 18px;
		padding: 0;
		font: inherit;
		font-size: 11px;
		font-weight: 700;
		line-height: 1;
		color: var(--text-muted);
		background: transparent;
		border: 1px solid var(--border-strong);
		border-radius: 50%;
		cursor: help;
	}

	.help [role='tooltip'] {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		z-index: 2;
		display: none;
		width: 280px;
		padding: 10px 12px;
		font-size: 13px;
		font-weight: 400;
		line-height: 1.4;
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius);
	}

	.help:not(.hidden):hover [role='tooltip'],
	.help:not(.hidden):focus-within [role='tooltip'] {
		display: block;
	}

	.deposit input.money {
		width: 140px;
	}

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

	input[aria-invalid='true'] {
		border-color: var(--error-text);
	}

	.top h2 {
		margin: 10px 0 0;
	}
</style>
