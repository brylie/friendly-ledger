# Screen: Import PayPal payments

Status: approved by the product owner on 2 December 2026, with the changes from the review folded in. Built. Choosing columns by hand in step 2 is not in v1 (decision D70).

Sources: the design canvas (layout and flow), `SPEC.md` sections 4.1, 5.5 and 5.6, and `examples.md` section A. Where the canvas and the spec disagree, the spec wins. The differences are listed at the end.

Route: `/import`. Sidebar label: "Import".

Design: artboard `Import` ("Import PayPal: preview before saving"). Compared on 3 December 2026: in step with this page. The app is in step too.

Where it stands: Undo is refused for an import with a payment in a sent letter (D76, 12 December 2026): spec page and app in step, the artboard does not show this state. Payments out (D78, 12 December 2026) replace the notice "Not imported, please check": spec page and app in step, artboard behind. Undo in the table is a button set apart from the row, and its question opens on "Cancel" (#57, 12 December 2026): spec page and app in step, artboard behind. The message when the earlier imports cannot be read (12 December 2026): spec page and app in step, the artboard does not show this state. Otherwise artboard, spec page and app in step.

## Purpose

The editor brings one PayPal report into the app, sees what will happen before anything is saved, and can take a whole import back later.

## Steps

The screen is one flow with four steps, shown as a row at the top: **1. Choose file**, **2. Check columns**, **3. Preview**, **4. Import**. Intro text under the title: "Nothing is saved until you choose "Import". You can undo a whole import later."

### 1. Choose file

- One button, "Choose PayPal file", opens the macOS file picker for `.csv` files. The app reads the file and never moves, changes or deletes it.
- Under the button, every time: "Use the file as downloaded from PayPal. Opening and saving it in Excel can change it." She can open any month's file in Excel before she imports it, so the line does not go away after the first import.
- Below it: the earlier imports (see "Earlier imports").
- Empty state, when nothing was ever imported: "No imports yet. Download the month's report from PayPal, then choose the file here."
- When the earlier imports cannot be read, the list says so instead: "The list of imports could not be read. Open Import again to try again."

### 2. Check columns

The app compares the file's header with the PayPal statement header in `SPEC.md` 4.1. This step is shown only when something needs the editor.

- All required columns found: the step is ticked and skipped.
- Fewer than half of the required columns are found (5 or fewer of the 11): the flow stops with "This file doesn't look like a PayPal statement." and "Choose a different file". The mapping is not shown (example A6a).
- A required column is missing: the flow stops here. Nothing is saved. The screen names each missing column. There is no column mapping (decision D70).
- Required columns: Date, Time, Time Zone, Description, Currency, Gross, Fee, Transaction ID, From Email Address, Name, Reference Txn ID.
- Optional column, used when present: Invoice ID.
- Never saved: Balance, Bank Name, Bank Account. Bank Name is only checked for being filled in, which marks a transfer to the bank. Not used: Net, Shipping and Handling Amount, Sales Tax.

### 3. Preview

Header: the file name, the date range of its rows, and the number of rows with data ("Nov 1 to Nov 30, 2026 · 112 rows"). A link: "Choose a different file".

Three counts, each with "Show them" to list the rows in a table under the counts ("Hide them" closes it). New payments and duplicates show date, payer, description or Transaction ID, and amount. Rows that are not money in show the row number in the file, the description and the amount. Bank Name, Bank Account and Balance are never shown, and nothing of those rows is stored.

| Count        | Label                       | Text under it                                                                 |
| ------------ | --------------------------- | ----------------------------------------------------------------------------- |
| New payments | "New payments"              | "Will be added to the 2026 records." (the tax year or years of the rows)      |
| Duplicates   | "Already imported, skipped" | "Same PayPal Transaction ID as an earlier import."                            |
| Not money in | "Not money in, skipped"     | "Transfers to the bank and PayPal holds." Lists the Description values found. |

Notices, shown only when they apply:

| When                                                          | Text                                                                                                                                            |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| A Description value is not in the app's list, positive amount | "New PayPal type: "Mystery Credit" (1 payment). These go to Needs your decision. You can say what the type means in Settings."                  |
| Rows dated in a closed month                                  | "3 payments are in October, which is closed. Reopen October to import them." These rows are not imported and not counted as new (example A12a). |
| A row is not in USD                                           | "1 payment is not in US dollars. It goes to Needs your decision. Payments in other currencies are not supported yet."                           |
| A row has no Transaction ID                                   | "1 payment has no PayPal transaction ID. It goes to Needs your decision."                                                                       |
| A Transaction ID that Excel turned into a number              | "1 row was not imported: This ID looks changed by Excel. Import the original file from PayPal."                                                 |
| A row cannot be read (bad date or amount)                     | "2 rows could not be read", with the row numbers and the reason. Import stays possible for the other rows.                                      |
| The seeded Description values are still unconfirmed           | No notice. This is a setting, not a problem with the file.                                                                                      |

"What the app suggests for the 84 new payments" (with the real count), with the line "You confirm each one in Categorize payments." One row per group, with a count. The counts of the groups add up to the new payments:

| Group                         | Meaning                                                                                                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contribution only             | One-time payments with nothing that contradicts a contribution, and recurring contribution plans                                                           |
| Subscription only             | A subscription with no contribution part (Basic, Low-income, International)                                                                                |
| Subscription and contribution | Patron subscriptions, split from the price list                                                                                                            |
| Refunds                       | Linked to the original payment when it is found                                                                                                            |
| Needs your decision           | No safe suggestion. The most common reasons are listed with counts. A payment out (money that left the PayPal balance) is one of them: "Payment out" (D78) |

Under the groups, one line for what else the file brings. It is not a group, because these payments are already counted above: "Also in this file: 6 new donors (1 possible match), and 3 new PayPal subscriptions. You look each subscription up in PayPal once." A part with a count of zero is left out, and the line is not shown when both are zero.

Buttons: "Back", and the main button "Import 84 payments" (with the real count). When there are no new payments, the main button is disabled and the text says "Nothing new in this file."

Empty rows at the end of the file are skipped without a message.

### 4. Import

- Everything is saved in one step: the import batch, the payments, their suggested split lines, and the new donors. If anything fails, nothing is saved, and the screen says "The import did not finish. Nothing was saved." with the reason in plain words.
- Then: "84 payments imported." and under it "75 have a suggestion. 9 need your decision." Then two buttons: "Categorize payments" (main) and "Import another file". An "Undo" message for the import is shown.

## Earlier imports

A table under step 1, with the heading "Earlier imports": file name, date imported, date range, new payments, duplicates skipped, and "Undo".

- "Undo import" is a secondary button in the last column, set apart from the row's data, not a link.
- Undo asks first: "Undo this import? Its 84 payments will be removed." If some are confirmed: "4 payments are confirmed. Their categorization will be lost." It also removes the donors and subscription links the import created (`SPEC.md` 5.6). An import never changes a payment of another import, so undo returns the app to the state before it.
- The question opens with the focus on "Cancel", never on "Undo the import".
- Undo is not offered when a payment of the batch is in a closed month or a sent letter. The row says why: "This import has payments in a closed month." or "This import has payments in a letter that was sent." A payment is in a sent letter when that letter's stored copy counted it (D76).

## Rules the screen must keep

- Nothing is written before "Import".
- The same file twice adds nothing (examples A5, A7).
- Tax year and date come from the file's own time zone (examples A2).
- No row is imported as income without a known Description role (examples A8, A9).

## Differences from the canvas

Compared with the artboard `Import` on 3 December 2026: the artboard and this page are in step.

Not on the artboard: choosing columns by hand, the file that is not a PayPal statement, the other notices, "Nothing new in this file." and an import that did not finish.

## Decided in the review

1. "Possible match" donors are decided later, on the Categorize screen.
2. ~~The mapping from step 2 is remembered as a setting, for the next import.~~ Dropped: no column mapping in v1 (decision D70).
3. One file per import. A custom statement that covers several months is still one file.
4. When backups are added, the line "A backup is made before every import." comes back (`release.md`).
