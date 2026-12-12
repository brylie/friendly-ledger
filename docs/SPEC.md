# Friendly Ledger: product and technical spec (v1)

This file is the handover from the design phase. It is written for a developer or coding agent who was not part of the design conversations. Read it fully before writing code. The UX designs are in the exported design canvas (HTML file) in this repository. Where this spec and the designs disagree, this spec wins.

## 1. What the app is

Friendly Ledger is a local-first desktop app for a small US nonprofit publication, Western Friend (legal entity: Friends Bulletin Corporation, a 501(c)(3)). It has one main user: the editor, who is not an accountant.

It does two jobs:

1. **Monthly income coding.** The editor imports the month's PayPal report, records checks from the bank statement, and assigns each payment to chart-of-accounts codes (with splits). The app exports the coded PayPal sheet in the format her bookkeeper already uses. This replaces work she does by hand in a spreadsheet today.
2. **Year-end donation acknowledgment letters.** Because every payment is already coded, the app can produce a correct thank-you letter for each donor in January, including the IRS-required wording.

The app is built for Western Friend only (decision D70). Settings hold the values that change, such as prices, accounts and the signer. They are not there to make the app reusable by other organizations.

The code is open source. The repository moves to the Western Friend GitHub organization before the first release. **No personal or financial data may ever be committed**: test fixtures use fake data only.

Checks are slightly more frequent than PayPal payments (the readership skews older), so check entry is a core flow, not a side feature.

### Timeline

- Testable prototype: Monday, December 7, 2026 (internal demo to the product owner). It must:
  - import the fake PayPal CSV: preview with counts, duplicates skipped, unknown types flagged;
  - show the Categorize screen: suggestions with reasons, split editor with account and class, Patron split, linking a subscription, Open in PayPal links, the Needs your decision queue, bulk confirm;
  - keep everything after a restart.
- Check-in with the editor: Friday, December 11, 2026. The same prototype, run with the fake CSV, to collect her feedback and answers to the open questions. Letters are not part of either date.
- Design for up to 5,000 payments and 2,000 donors per year (real numbers to confirm).
- Ready for real use: first week of January 2027, so letters can be printed and mailed by January 31.

## 2. Users and UX principles

- One user, a few sessions per month, heavy use in December and January. Assume she forgets details between sessions.
- Plain language. No accounting jargon without a one-line explanation next to it.
- **Suggest, never silently decide.** Every automatic classification is a suggestion with a visible reason ("$90.00 is the Patron print subscription price") until the editor confirms it.
- **Show the consequence.** When splitting a payment, show live how it affects the donor's letter.
- **Show where each decision came from:** "Suggested", "Linked plan", "You decided", or "Imported from spreadsheet". There are no user-made rules in v1.
- **The design canvas is a guide** for layout and flow. This spec and `glossary.md` win for behavior and wording. The screens that are built are specified in `docs/screens/`.
- **Everything is undoable** except sent letters and closed months (closed months can be reopened explicitly). This means two things: a confirmed payment can be changed at any time until its month is closed, and the last action (confirm, bulk confirm, merge, import) has an "Undo" message. There is no general undo history.
- **One clear next step** on the Home screen.
- Accessibility: WCAG AA contrast, full keyboard use, visible focus, body text 15 to 16 px, no meaning by color alone.
- **Dark mode by default.** Settings offers Dark (default), Light, and Match macOS. The design canvas shows the light theme; the same layouts apply to both. Letters and PDFs are always light, because they are printed. Color tokens for both themes are in `SCAFFOLD.md`, step 9.

## 3. Domain rules

### 3.1 IRS rules (summary, not legal advice)

- A donor needs a written acknowledgment for any single contribution of $250 or more to deduct it. One annual summary letter may cover many contributions.
- **Quid pro quo:** if a donor pays more than $75 and receives goods or services (for example a subscription), the letter must describe what they received and give a good-faith estimate of its value. Only the amount above that value is a contribution. The app describes every payment that has both a value part and a contribution part, whatever its amount (decision D24): the disclosure is required above $75 and harmless below it.
- If nothing was received in return, the letter says so ("no goods or services").
- PayPal fees do not reduce the donor's contribution amount.
- The organization's accountant should review the letter wording before first use.

### 3.2 Who gets a letter

- Rule: **a donor gets a letter if their payments in the tax year include any contribution portion.** Letters show the cumulative total for the year.
- Plain subscriptions (no contribution portion) get no letter. This covers Basic, Low-income, International and group subscriptions.
- Monthly donors (for example $15 or $45 per month) get one letter with their total.
- All letters are sent once, at year end (target: by January 31).
- The letter goes to the **payer**, even for gift subscriptions delivered to someone else.
- There is no minimum: every donor with any contribution gets a letter (decision D54). The meeting notes say "donations of $45 or less do not receive letters". That line is about the $45 and $20 subscription payments, which have no contribution part.
- A donor gets a letter when the yearly contribution total is more than $0.00. There is no setting for it (decision D72).
- The current letters state the contribution amount only, not the subscription amount.

### 3.3 Subscriptions and prices (2026)

Subscriptions are PayPal plans that renew yearly. Value = the part that is not a contribution.

| Product (as named in PayPal)           | Price | Value | Contribution |
| -------------------------------------- | ----- | ----- | ------------ |
| Basic Subscription - Print             | 45    | 45    | 0            |
| Basic Subscription - PDF               | 39    | 39    | 0            |
| Basic Subscription - Both Print & PDF  | 57    | 57    | 0            |
| Patron Subscription - Print            | 90    | 45    | 45           |
| Patron Subscription - PDF              | 78    | 39    | 39           |
| Patron Subscription - Both Print & PDF | 114   | 57    | 57           |
| Low-income Subscription - Print        | 20    | 20    | 0            |
| Low-income Subscription - PDF          | 20    | 20    | 0            |
| Low-income Sub. - Both Print & PDF     | 30    | 30    | 0            |
| International Subscription - Print     | 65    | 65    | 0            |
| International Subscription - PDF       | 39    | 39    | 0            |
| International Sub. - Both Print & PDF  | 85    | 85    | 0            |

- **Patron is confirmed as 50% contribution** (400 Subscriptions + 420 Contributions, equal halves).
- **No physical items or gifts** come with any subscription or donation (confirmed). The only goods or services are the subscriptions themselves.
- International prices are higher because of postage, not a contribution.
- Some prices collide (39, 20). That is harmless: the colliding products have the same value and no contribution.
- **Recurring donations are also PayPal plans** (for example a $15 monthly plan). They start as 100% contribution (account 420). The plan catalog must therefore have a `kind`: `subscription` or `recurring_donation`.
- Prices are versioned by year. A price list row has `valid_from` / `valid_to`.

### 3.4 Group rates (paid by check, per subscriber)

| Group size | Print | PDF | Both |
| ---------- | ----- | --- | ---- |
| 1 to 4     | 45    | 39  | 57   |
| 5 to 15    | 37    | 31  | 52   |
| 16 or more | 32    | 26  | 46   |

- 100% to account 400. No letter.
- The group subscription feature was shelved until next year. For v1, the app does not store this table (decision D72); it is here for coding by hand. The editor codes group orders by hand (account 400).
- **Out of scope for v1:** one order with mixed formats; a meeting contribution added on top of a group order. The editor enters these by hand with split lines. Do not auto-suggest them.
- Group orders are sometimes paid through the PayPal donate button with a note. The statement has no note column, so the editor reads the note through "Open in PayPal".

### 3.5 Chart of accounts (income accounts relevant to v1)

| Code   | Name                           | Letter role                                                                                 |
| ------ | ------------------------------ | ------------------------------------------------------------------------------------------- |
| 400    | Subscriptions                  | value (stated on Patron letters, not a contribution)                                        |
| 410    | Ad Revenue                     | none                                                                                        |
| 420    | Contributions- Individuals     | contribution                                                                                |
| 420.2  | Contributions- Quaker Meetings | contribution (picked with the quick choice "A contribution from a meeting or organization") |
| 420.31 | Special Giving- Major Gifts    | contribution                                                                                |
| 420.32 | Special- Gifts that Earn Match | contribution (donor's own part)                                                             |
| 420.33 | Special- Major Gifts, Matching | contribution (on the letter of the organization that paid it, never the employee's)         |
| 430    | YM Subsidies                   | none (to confirm)                                                                           |
| 450    | Interest Inc.                  | none                                                                                        |
| 465    | Sales - Backlist               | none (bookstore)                                                                            |

- Each split line also has a **class**: `magazine`, `web`, `books` (list is configurable).
- PayPal fees post to an expense account, probably 620.9 Online Sales Fees (to confirm). Expense accounts are otherwise out of scope.
- The full chart has many expense accounts. v1 only needs income accounts, the fee account and the editor's accounts for payments out: 610.2 Travel for Fellow, 630.41 Maintenance Technical/Web and 630.42 misc online service fees (decision D78).

## 4. Data sources

### 4.1 PayPal CSV (monthly, the main source for PayPal payments)

The editor's file is a PayPal **monthly or custom statement** (https://developer.paypal.com/reports/monthly-custom-statements, read 2 December 2026). It is not the Activity Download report. A statement has exactly these 18 columns:

```
Date,Time,Time Zone,Description,Currency,Gross,Fee,Net,Balance,Transaction ID,From Email Address,Name,Bank Name,Bank Account,Shipping and Handling Amount,Sales Tax,Invoice ID,Reference Txn ID
```

Example row:

```
9/8/26,4:05:00,America/Los_Angeles,Subscription Payment,USD,15,-0.80,14.20,"12,345.67",FAKE0000000000001,person@example.com,Person,,,0,0,00000000000000000000000000000001,I-FAKESUB00001
```

Parsing rules:

- A statement includes only transactions that change the PayPal balance. Pending items (uncaptured authorizations, pending eChecks, unresolved disputes) are not in it, so there is no Status column and none is needed. Refunds and reversals do appear. The columns are fixed: Note and Item Title cannot be added, and "Open in PayPal" is the way to read a payer's note.
- PayPal's reports can change. So the header check is strict, and the meaning of each Description value is data, not code.
- **Her file has been through Excel.** PayPal writes `MM/DD/YYYY` dates and two-decimal amounts. Her sample has short dates such as `9/8/26`, amounts such as `15` and rows of only commas at the end, which is what Excel does when it saves a CSV again. The importer accepts both forms.
  - Excel can also turn an ID into a number such as `1.23457E+16`. A Transaction ID that looks like that stops the row, with the reason "This ID looks changed by Excel. Import the original file from PayPal."
  - The Import screen says once: "Use the file as downloaded from PayPal. Opening and saving it in Excel can change it."
- Dates are `MM/DD/YYYY` or `M/D/YY`. Times are in the `Time Zone` column (America/Los_Angeles). **Assign the tax year in that time zone**, not UTC and not the computer's local time.
- `Description` holds the PayPal payment type (for example "Subscription Payment").
- `Gross` may have no decimals ("15"). `Fee` is negative. `Balance` has thousands separators. Store money as **integer cents**.
- `Reference Txn ID` is the parent transaction. A value starting with `I-` is a **subscription ID**. Anything else is a parent Transaction ID, such as the original payment of a refund.
- There is **no plan ID** in the export. Plans are identified by linking each `I-...` subscription ID to a plan once (see 5.2).
- `Invoice ID` looks generated by the website. Keep it; it may later link to website orders.
- The file ends with many empty rows (only commas). Skip them.
- `Transaction ID` is unique. Use it to skip duplicates when a file is imported twice.
- A row with an empty `Transaction ID` goes to "Needs your decision" with the reason "No PayPal transaction ID." It is never imported silently. On a second import, a row with the same date, time, gross and email counts as the same row and is skipped.
- Ignore: Balance, Bank Name, Bank Account, Shipping and Handling Amount, Sales Tax. Bank Name and Bank Account are filled in on transfers to the bank. The importer may use "Bank Name is not empty" as a sign that a row with an unknown Description value is a transfer, but it never saves either value.
- **Description values have a role**, kept in a table the editor can change (`paypal_descriptions`): income, refund, or not money in. A statement shows everything that moves the balance, so transfers to the bank, currency conversions, fee adjustments and holds are expected. Only "Subscription Payment" has been seen in her file. PayPal does not document the Description values of a statement, so the other seeded values are guesses, marked unconfirmed, until she sends her real list.

  | Role         | Seeded Description values                                                                                                                                                      |
  | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | income       | Subscription Payment, Donation Payment, Website Payment, Express Checkout Payment, General Payment, Mobile Payment                                                             |
  | refund       | Payment Refund, Payment Reversal, Chargeback                                                                                                                                   |
  | not money in | General Withdrawal, User Initiated Withdrawal, General Currency Conversion, Hold on Balance for Dispute Investigation, Reversal of General Account Hold, General Authorization |

  The seed also holds the names from PayPal's transaction event code reference (https://developer.paypal.com/reports/reference/t-codes/, read 2 December 2026) where they differ: "Standard web checkout payment" (income), and "General authorizations", "General withdrawal - bank account", "Manual withdrawal", "Bank deposit to PayPal account", "General account hold" and "Hold on available balance" (not money in). That reference writes the names in sentence case ("Subscription payment"), and does not list "Website Payment" or "User Initiated Withdrawal", so matching ignores capitals and those two stay as guesses.
  - Rows that are not money in are **not stored**. The preview counts them and lists their Description values.
  - An unknown value with a positive Gross is stored as "Needs your decision" with the reason "PayPal type not recognized." The preview names the new value so it can be added to the table.
  - **Payments out** (decision D78). Any other row with a negative Gross is a payment out: money that left the PayPal balance, such as a purchase or a service fee. That includes a value with the role income and a value the app does not know. Refund and not-money-in values, and rows with Bank Name filled in, are not payments out. A payment out is stored with no donor and no suggestion. It goes to "Needs your decision" with the reason "Payment out of the PayPal balance. Choose the expense account." On Categorize the editor picks an expense account. Its lines add up to the negative Gross. Once confirmed, it is in the month's PayPal sheet as a negative row on its expense account. It never counts toward a contribution total or a letter (example A14).

- **Refunds** are stored as their own payment in the month they happened, linked to the original payment. The fee is stored as PayPal gives it. A refund reduces the original payment's contribution for letter totals, even when the original is in a closed month; the closed month itself does not change. If the original is in an earlier tax year whose letter was sent, the refund goes to "Needs your decision" with the reason "Refund of a 2025 payment. The 2025 letter was already sent." (with the real year).
- **Donors are created at import** (see 5.5).
- **Other currencies.** A payment in another currency goes to "Needs your decision" with the reason "Payments in other currencies are not supported yet." It has no lines, and Confirm stays disabled. A refund in another currency goes to "Needs your decision" too (example C5).
- **Closed months.** Rows dated in a closed month are not imported, so an import cannot change a month already sent to the bookkeeper. The preview says "3 payments are in October, which is closed. Reopen October to import them."
- **Not a PayPal statement.** When fewer than half of the required columns are found, the app says "This file doesn't look like a PayPal statement.".
- Validate headers on import. If a required column is missing, the import stops and names the missing columns. There is no column mapping (decision D70).

### 4.2 The editor's coded PayPal sheet (her current spreadsheet format)

This is what she sends the bookkeeper monthly today. The app must **export** this format (v1). It does not import it: the earlier months are categorized in the app (decision D71).

| date       | from / (TO)          | category               | class    | amount | PayPal fee |
| ---------- | -------------------- | ---------------------- | -------- | ------ | ---------- |
| 9/10/2026  | person a             | 420 - donation         | magazine | 15     | -0.80      |
| 10/3/2026  | person c             | 465 - books, back list | books    | 21     | -0.91      |
| 12/24/2024 | person e             | 400 - subscription     | magazine | 45     | -1.39      |
| 12/24/2024 | :: split :: person e | 420 - donation         | magazine | 45     | 0          |

- Her workbook stores real Excel dates. The export writes **date cells**, displayed as `m/d/yyyy`.
- Split lines start with `:: split ::` and carry fee 0. The fee is on the first line only.
- Category strings are not exactly the chart names (for example "420 - donation" vs "420 · Contributions- Individuals"). Keep a mapping from category strings to account codes.
- Her dates may differ from PayPal's by a few days (recording date). Hand-entered data has typos (the sample has a year of 1962).

### 4.3 The bank workbook (checks)

- She has one large Excel workbook with several sheets, including bank debits and credits for all platforms. Her bank cannot export CSV.
- The coded PayPal transactions are on a separate sheet.
- **Ownership rule to avoid double counting:** PayPal payments come only from the PayPal CSV. Checks and other non-PayPal income come from the bank side. The app never reads PayPal lines from the bank side as income, and ignores PayPal-to-bank transfers.
- v1: checks are typed in the Record checks screen, and matched against the deposit total on the bank statement when she types it (decision D63). Importing checks from the workbook is a possible later step (waiting on a sample of that sheet).

### 4.4 Donor mailing addresses

- Addresses are **not** in the PayPal report or the transaction records. They live in a separate database.
- **v1 does not import addresses.** Why: matching a second database to donors is the most complex part of letters and is not needed to prove the app.
- Each donor has an **optional** mailing address, typed by hand in the donor screen. It carries over to later years.
- The letter prints the address block only when the donor has an address. Otherwise the letter starts with the date and greeting. A missing address never blocks a letter.
- The Letters screen exports a **recipient list** (CSV: name, email, contribution total, letter version) for every donor who gets a letter. The editor can use it with her address database for envelopes or labels.
- Later: an address import from that database (match by email first, then name).

### 4.5 Sample letter (current wording, seed for template)

```
Western Friend                         <- heading, prominent; final letterhead TBD

{letter_date}

{donor_name}            <- address block: only if the donor has an address
{street_address}
{city}, {state} {zip}

Dear {greeting},

Thank you for your generous contribution to Western Friend in {year} in the amount of {total}. You received no goods or services in exchange for this contribution.

Western Friend is published under the 501(c)3 nonprofit status of Friends Bulletin Corporation, EIN 93-1156843.

Thanks again for your steady support of Western Friend. I am glad to join you in supporting this long-standing publishing venture, which helps keep Friends in the West connected with each other – and with Friends beyond our region as well – during this tumultuous moment in history.

In gratitude,


Caitlin Churchill
Editor / Executive Director
```

The PDF must include the EIN and match this layout (confirmed in the meeting).

There must be **two versions**:

1. **Contributions only:** as above.
2. **Includes a subscription (Patron):** the first paragraph says "contributions" and the total, then adds a locked paragraph per quid pro quo payment, for example: "This total includes $45.00 from your subscription payment of $90.00 on November 14, 2026. In exchange for that payment you received a one-year Patron print subscription to Western Friend, with an estimated value of $45.00. You received no goods or services in exchange for your other contributions."

The words for what the donor received ("a one-year Patron print subscription to Western Friend") come from the plan's `letter_description`, so the template names no plan.

The letter wording is fixed in the app. There is no wording editor and no signature image in v1 (decision D70). The organization details and the signer are editable in Settings. A letter uses the current values only until it is marked as sent. A sent letter keeps its snapshot, so a later change of signer, name, EIN or wording never rewrites a letter that was mailed.

## 5. Matching and suggestion logic

### 5.1 Order of suggestions for a PayPal payment

1. **Linked subscription:** `Reference Txn ID` is an `I-...` ID already linked to a plan. Split by the plan's price list entry. Highest confidence.
   - The price is the plan's price list entry valid on the payment date. Older entries stay in `plan_prices`, so past prices still match.
   - If the amount differs from that price: "Needs your decision", with the reason "The Patron print subscription costs $Y on this date, but this payment is $X."
   - If the plan has no price on that date: "Needs your decision".
2. **Price match on an unlinked subscription payment:** amount equals a plan price. Suggest that plan's split. On confirm, also link the `I-...` ID to the plan, so renewals match automatically.
   - If two plans share the price and split it the same way, suggest that split and link no plan. If they split it differently: "Needs your decision".
   - If the amount matches no plan price: "Needs your decision", with a recurring contribution (420) offered as the first choice. Why: a subscriber still paying an old price must not be suggested as a contribution.
3. **No subscription ID:** suggest a contribution (420) only if nothing contradicts it. Send to "Needs your decision" if the amount equals a single subscription price on the payment date (plans of kind subscription only; not group rates, not multiples).
4. Otherwise: "Needs your decision".

**Similar payments.** The Categorize screen can confirm several payments in one step. Similar means: not yet confirmed, in the same month, with the same suggestion reason. "Same reason" compares stored values, never the reason text: the suggestion code, the plan ID, and the amount when no single plan applies (a price two plans share). The editor sees the list first. It is a bulk confirm, not a stored rule, and it is never based on the payer alone.

**Payment status changes:**

| From                      | To                          | When                                                                                                              |
| ------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| (import)                  | suggested                   | A safe suggestion exists                                                                                          |
| (import)                  | needs_decision              | No safe suggestion                                                                                                |
| suggested                 | confirmed                   | Editor confirms (or bulk confirm)                                                                                 |
| suggested                 | needs_decision              | Editor clicks "Not right"                                                                                         |
| needs_decision            | confirmed                   | Editor enters split lines that add up                                                                             |
| suggested, needs_decision | excluded                    | Editor marks it "Not income"                                                                                      |
| excluded                  | needs_decision              | Editor restores it                                                                                                |
| suggested, needs_decision | suggested or needs_decision | Editor changes the donor, or a price or an account changes in Settings (decision D50), and the app suggests again |
| confirmed                 | confirmed                   | Editor edits the split (month open)                                                                               |

All changes are blocked while the payment's month is closed or the payment is in a sent letter.

Always show the reason for a suggestion in plain words. Reasons name plans exactly as Settings does.

The rules are in `src/lib/domain/suggestions.ts`. Each result has a code (for example `price_match`), which is stored with the payment and is what "the same suggestion reason" compares.

### 5.2 Subscription links (`I-...` to plan)

- Table of subscription ID, payer, plan, linked date.
- Unknown IDs show "Not linked to a plan yet" with an **Open in PayPal** link so the editor can look up the plan in her browser.
- No PayPal API in v1 (no API key available). Links, as far as we know (verify with a real ID):
  - Transaction: `https://www.paypal.com/activity/payment/{transaction_id}`
  - Subscription: `https://www.paypal.com/billing/subscriptions/{subscription_id}`

### 5.3 Checks

- Entered in a deposit batch, with the deposit total from the bank statement when she has it. The app shows matched or how much it is off. Without the total, the deposit is saved and not compared (decision D63).
- The screen is specified in `docs/screens/checks.md`. A check belongs to the month of its deposit (decision D41). A check that needs a split is finished on the Categorize screen (decision D44).
- Each check stores the date written on it, and the batch stores the deposit date. The tax year comes from the **date on the check**. (Default until confirmed with the editor and the accountant: open question 12.)

### 5.4 First-time setup import

**Not in v1 (decision D71).** The editor imports each earlier PayPal statement and categorizes it in the app. The rules below are kept in case the decision is looked at again.

- Inputs: PayPal CSV for the year so far, and her coded PayPal sheet for the same period.
- Match rows by same gross and same fee, dates within 5 days. Copy codes and splits onto matched PayPal payments.
- Unmatched PayPal rows go to "Needs your decision". Unmatched sheet rows are listed for checking (often typos).
- Her spreadsheet is only read, never changed.

### 5.5 Donors at import

- A donor is created at import, so the Categorize screen can show it.
- Match order: (1) email, exact and case-insensitive, against all of a donor's emails: automatic. (2) Same name with a different or missing email: shown as "Possible match" with Confirm / New donor. Never automatic.
- One person with two emails: the editor merges the donors, and the donor keeps both emails. Later payments from either email then match automatically.
- **Organizations:** the app does not guess from the payer's name, and a donor has no person or organization type (decision D72). For a Quaker meeting the editor picks the quick choice "A contribution from a meeting or organization", which uses 420.2. The account is a setting.

### 5.6 Import undo

Undo deletes the batch's payments, the donors the batch created that have no other payments, and the subscription links created by confirming payments in the batch. If any payment in the batch is confirmed, the undo dialog says how many and that their categorization will be lost. Undo is blocked if any payment is in a closed month or a sent letter.

An import never changes a payment of another import. Undo therefore returns the database to the state before the import, and a test compares every table to check it.

## 6. Data model (starting point)

All money as integer cents. All tables have `created_at`, `updated_at`.

The schema is in `src-tauri/migrations/0002_schema.sql`, and the seed data (section 10) is in `0003_seed_western_friend.sql`. If this list and the migrations disagree, the migrations are right. Account codes are text (`420.31`), dates are text (`YYYY-MM-DD`).

- `donors`: id, display_name, greeting, emails (separate table `donor_emails` for many), optional address fields (all nullable), notes, merged_into_id.
- `payments`: id, source (`paypal` | `check`), external_id (PayPal Transaction ID, unique per source), date_local, time_local, time_zone, tax_year, gross_cents, fee_cents, currency, payer_name_raw, payer_email_raw, description_raw, reference_txn_id, invoice_id, note, check_number, check_batch_id, refund_of_payment_id (a refund points at the original payment), is_payment_out (1 for a payment out, D78), donor_id, status (`needs_decision` | `suggested` | `confirmed` | `excluded`), suggestion_code, suggestion_params, suggested_plan_id (why the app suggested a split or asked for a decision; the params are the values of the reason as JSON, and the sentence is built from them when shown), import_batch_id, month_id. For a check, date_local is the date written on the check.
- `allocations`: id, payment_id, account_code, class, amount_cents, value_description (for letters), source (`suggested` | `user` | `plan` | `imported`), sort_order. Sum of allocations must equal gross; this is checked in code, not by the database.
- `accounts`: code, name, kind (`income` | `expense`), letter_role (`contribution` | `contribution_org` | `value` | `none`), default_class, active.
- `classes`: code, name, sort_order, active. The configurable list of classes (`magazine`, `web`, `books`).
- `paypal_descriptions`: description, role (`income` | `refund` | `not_money_in`), confirmed. A payment out has no role of its own: the sign of the amount decides (D78). What each value of the PayPal Description column means (section 4.1).
- `sheet_categories`: category, account_code. Maps the category text in the editor's coded sheet to an account (section 4.2).
- `plans`: id, paypal_plan_id (optional), name (as PayPal names the plan), short_name (the name on screen, in plain words), kind (`subscription` | `recurring_donation`), letter_description, active.
- `plan_prices`: plan_id, valid_from, valid_to (empty = still in use), price_cents, value_cents, value_account, contribution_account. The contribution is price minus value.
- `subscriptions`: subscription_id (`I-...`), plan_id, donor_id, linked_by_payment_id (the payment whose confirmation created the link, so undo can remove it), linked_at. An ID with no row is "not linked to a plan yet".
- `check_batches`: id, deposit_date, expected_total_cents (empty when no bank statement amount was typed, D63), status (`open` | `saved`).
- `import_batches`: id, kind (`paypal_csv` | `coded_sheet`), file_name, imported_at, row_counts (JSON). Undo = delete the batch's payments if none are in a closed month or sent letter. Donors keep the ID of the batch that created them (`import_batch_id`), and a new donor with the same name as another keeps that donor's ID (`possible_match_donor_id`) until the editor answers.
- `months`: id, year, month, status (`open` | `closed`), closed_at.
- `letters`: id, donor_id, tax_year, version, status (`draft` | `ready` | `sent`), sent_at, method, snapshot (frozen rendered content).
- `settings`: key/value for organization details, signer, letter template parts, time zone, PayPal fee account, appearance, backup folder.

## 7. Screens (v1)

See the design canvas for layouts. Each screen below exists there.

1. **Home:** months of the tax year (closed / in progress / not started), the current month's checklist (import, checks, categorize, close and export), "Needs your attention" list, totals by account, backup status.
2. **Import PayPal:** choose file, header check, preview (new, duplicates skipped, not money in, suggestions by type, new subscriptions), confirm. Earlier imports with undo.
3. **Categorize payments:** one at a time (default) and table view. Payment details with Open in PayPal links, donor match, suggestion with reason, split editor with account + class + amount + letter role, quick choices, live "effect on the letter" preview, blocking error when lines do not add up. Offer to apply the same split to similar payments.
4. **Record checks:** deposit batch, fast keyboard entry, running total vs bank statement.
5. **Close month and export:** totals by account, export preview in the coded-sheet format, export .xlsx, close/reopen month.
6. **Year-end letters:** who gets a letter, pre-flight checklist (uncoded payments, possible duplicate donors; missing addresses are information only, not a blocker), letter list with status, "Export the year" (every categorized payment of the year as .xlsx, D79), export PDFs for print, export recipient list (CSV), mark as sent (locks the letter).
7. **Letter preview:** both versions, highlight of filled-in fields.
8. **Settings:** organization (legal name, publication name, EIN, return address, time zone), letters (signer, who gets a letter), chart of accounts with letter roles, plans and prices (link to price list), PayPal subscription links, PayPal report format, backups.
9. **Price list:** per year, editable value per product, computed contribution.
10. **First-time setup import** (5.4). Not in v1 (decision D71).
11. Not designed yet: Donors list, donor detail, donor merge. Keep them simple: list with flags (missing address, possible duplicate), detail with payments and letters, side-by-side merge with undo.

## 8. Out of scope for v1

- PayPal API.
- Expense accounts and full bookkeeping.
- Importing checks from the bank workbook (later, after seeing a sample).
- Mixed-format group orders and contributions on top of group orders (manual split only).
- Sending email from the app. **v1 stops at PDF letters** (one combined PDF for printing plus one PDF per donor). Email is a stretch goal.
- Group-rate matching (shelved until next year; see 3.4).
- Importing addresses from the separate address database (see 4.4). Addresses are optional and typed by hand in v1.
- Multiple users or sync between computers.
- Never asked for, so not built (decision D70): correction letters for a letter already sent, a letter wording editor, a signature image, a list of payments under the letter total, a settings file export and import, a column mapping step on import, a tax-year override on checks, and group-rate matching.

## 9. Technical decisions

- **Stack:** SvelteKit 3 (TypeScript) + Tauri 2 + SQLite. Tool versions are pinned in `mise.toml`.
- **SvelteKit 3 as a static SPA:** configured in `vite.config.ts` (SvelteKit 3 has no `svelte.config.js`). `adapter-static`, `ssr = false`, `prerender = false` for every route. No `+page.server.ts`, no form actions, no server hooks. Tauri has no Node server.
- **Database:** `tauri-plugin-sql` with SQLite. Migrations are an append-only, versioned list applied at startup in a transaction. Never edit a released migration. Migrations become frozen at the first release tag (decisions D19 and D56). A release tag is `v` and a semantic version, such as `v1.0.0`. A pre-release tag, such as `v0.1.0-rc.1`, is a test build and does not freeze them. Debug builds use their own database file, `friendly-ledger-dev-<folder>.db`, one per checkout, filled with fake data when new (D75).
- **App identifier:** `org.westernfriend.friendlyledger`, set in `tauri.conf.json`. Never change it. It decides the data folder; changing it makes existing data appear lost.
- **Backups:** copy the database file automatically before migrations, before every import, and after each session. Follow the 3-2-1 rule agreed in the meeting: the original, a copy on an external drive, and a copy in an iCloud Drive folder. The user picks the backup folders in Settings. Show last backup time on Home. Provide restore.
- **Platform:** the editor uses a **Mac**. Build and test for macOS first.
- **Updates:** `tauri-plugin-updater` with signed releases on GitHub (`tauri-action` in CI). Sign with a paid Apple Developer ID certificate and notarize, so the app installs without security warnings. The developer holds the Apple Developer ID and signs and notarizes the app. Build for Apple silicon only, macOS 27 or later (D59). For now, the developer builds, signs and notarizes on their own Mac with `scripts/release-local.sh` (D60, which pauses D58). See `docs/release.md`.
- **Open source hygiene:** add `*.db`, `*.sqlite`, real CSV/XLSX exports and backup folders to `.gitignore`. Fixtures in `tests/fixtures/` contain fake names, emails and IDs only.
- **Money:** integer cents everywhere. Format only at display.
- **Time zone:** tax year from the payment's own time zone (America/Los_Angeles for PayPal).
- **Privacy:** no SSNs or bank account numbers stored. Rely on OS disk encryption (FileVault/BitLocker) for data at rest.
- **Exports:** .xlsx for the bookkeeper sheet, PDF for letters.

## 10. Seed data

Seed on first run (and keep editable): the chart of accounts in 3.5, the price list in 3.3, the letter template in 4.5, organization details (Friends Bulletin Corporation, Western Friend, EIN 93-1156843, signer Caitlin Churchill, Editor / Executive Director), time zone America/Los_Angeles, category-string mapping for the coded sheet ("400 - subscription" to 400, "420 - donation" to 420, "465 - books, back list" to 465, "420.2 · Contributions- Quaker Meetings" to 420.2).

## 11. Open questions (do not guess; leave configurable)

An "Until answered" line is a placeholder, not a decision. Do not build more on it until the editor answers.

1. Confirm with the editor: every donor with any contribution gets a letter (no minimum). The question to ask: "Does every donor get a letter, even for a single $20 donation?" (see 3.2)
2. Exact letterhead content (the editor will send heading and address details).
3. How does the editor address envelopes today: from her address database (labels or mail merge), or with window envelopes? If window envelopes, the address on the letter becomes important and the address import may move up (see 4.4).
4. Which account receives PayPal fees (620.9 or 620.1).
5. Answered 11 December 2026: every donor with a contribution gets a letter, organizations included (Quaker meetings and matching organizations too). The editor decides whether to print or send each one. The app has no special handling (decision D69). Still open: does 430 ever go on a letter? It is not a contribution account now.
6. Low-income subscription value on records: price paid or Basic price (no letter either way).
7. Removed 11 December 2026: there is no "One year of magazine" product (decision D72).
8. Does she download a **monthly statement** or a **custom statement** from PayPal? Monthly statements fit her routine and are the simplest instruction to give.
9. Structure of the bank workbook's check rows (one row per check, or deposit totals only).
10. Accountant review of the version 2 letter, with the wording as it is now (decision D21). Descriptions to confirm: "a one-year Patron print subscription", "a one-year Patron PDF subscription", "a one-year Patron print and PDF subscription".
11. Answered 11 December 2026 (decision D62): the editor types the January to November 2026 checks into Record checks, one deposit at a time, with each deposit's real date. No importer for now. The question was: how do 2026's checks get into the app before the January letters? The other options were importing the check rows from her workbook, or writing letters for PayPal donors only this year. Look at it again after she has entered a few deposits by hand.
12. Which date sets a check's tax year? Built as: the date on the check (5.3). Confirm with the editor and the accountant.
13. Which Description values appear in a year of her statements? (A list of the values only, no other data.) Until answered: the seeded list in 4.1, marked unconfirmed.
14. Does she open the PayPal file in Excel before saving it? If so, ask her to keep the original download for the app.
15. What does she do today when a payment from an earlier year is refunded after its letter was sent? Until answered: "Needs your decision" (4.1).
16. Removed 11 December 2026: these platforms are not used.
17. Real yearly volumes: PayPal payments, checks, donors, letters.
18. The editor's macOS version and chip.
19. Do payments or refunds in another currency happen at all? The editor says everything is in US dollars. Until a real example is seen: they go to "Needs your decision" (4.1), and nothing more is built.
20. Examples C1 (the refund's donor) and C5 were worded by the coding agent, not by the editor. They are unconfirmed.
21. Answered 11 December 2026: "Deposit on bank statement" is a field she types from the bank statement, so the app can compare it with the checks. The note came from taking it for a total the app works out. A "?" beside the field now explains it (`docs/screens/checks.md`). Later the same day the field became optional (decision D63): a deposit without it is saved and not compared.
22. From the same check-in: payments out (negative amounts) are to be categorized too. They never appear on letters. Answered 12 December 2026: the codes arrived, and payments out are built (4.1, decision D78, issue #14). Which Description values they carry is still question 13.
23. Answered 12 December 2026, on the product owner's behalf, for review (decision D79): "Export the year" on Year-end letters saves every categorized payment of a tax year, PayPal and checks, money in and out, as one `.xlsx` file, one row per split line. Columns: date, source, name, account, class, amount, fee, check number. The coded PayPal sheet (4.2) stays as it is. Tracked in issue #15.
24. From the same check-in: on Categorize she wants to go back to payments she categorized or skipped, to compare or correct them. Built as "‹ Previous payment" and "Next payment ›" over the payments seen (`docs/screens/categorize.md`). To confirm with the editor.

### MVP boundary

Any case that the main flow does not need goes to "Needs your decision" with a plain reason, and the editor handles it by hand. No automation, no special logic and no new examples for it.

This covers: other currencies, refunds of payments in other files or earlier years, refund conversions, group orders, organizations beyond the 420.2 quick choice, and unusual PayPal types.

The refund code that exists is tested and stays, but it is frozen: no further work on it. Ask the human before starting anything that is not in the build order.

## 12. Suggested build order

**Prototype for Monday, December 7** (steps 1 to 4, with fake data): the editor should be able to import a fake PayPal CSV, see suggestions, and code payments with splits. Packaging and signing can wait.

1. Project setup: SvelteKit 3 static + Tauri 2, identifier fixed, SQLite with migration runner, backup-before-migration. (Backup-before-migration is postponed until after the prototype. It must be done before the editor's first install: see `docs/release.md`.)
2. Settings and seed data: accounts, price list, organization.
3. PayPal CSV import with parsing rules, duplicate skipping, import batches and undo. Unit tests with the sample row.
4. Categorize screen: suggestions (5.1), split editor, subscription linking.
5. Checks entry.
6. Close month and export to the coded-sheet format. Test against the sample sheet layout.
7. ~~First-time setup import and matching.~~ Dropped (decision D71): the earlier months are imported and categorized one statement at a time.
8. Donors list, detail (with the optional address), merge.
9. Letters: rules, both template versions, PDF export, mark as sent, frozen snapshots.
10. Packaging, signing, updater.

Write tests for: CSV parsing (dates, decimals, empty rows, time zones at year boundaries), price and group-rate matching, allocation sums, letter eligibility, and letter text for both versions.
