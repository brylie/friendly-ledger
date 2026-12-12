# Screen: Categorize payments

Status: approved by the product owner on 2 December 2026. On 3 December 2026 she asked for a new layout of the one-at-a-time view, after clicking through the screen: it was too dense, and the question was hard to find. She approved the layout below the same day, and it is built. It follows the canvas artboard "Categorize v2". The reasons, the rules, bulk confirm and the Table view are unchanged.

Sources: the design canvas (layout and flow), `SPEC.md` sections 3, 5.1, 5.2 and 5.5, `examples.md` section B, and `glossary.md`. Where the canvas and the spec disagree, the spec wins. The differences are listed at the end.

Route: `/categorize`. Sidebar label: "Categorize payments", with the number of payments still to do.

Design: artboard `CategorizeV2` ("Categorize v2: one question, answers in plain words"). The artboard `Review` is the old design. It is on the Archive page of the canvas.

Where it stands: Spec page and app in step, payments out included (D78, 12 December 2026), with the actions kept in view (#55) and opening one payment from Home (#58), both 12 December. Artboard behind: the actions kept in view at the bottom of the window, payments out (12 December), "‹ Previous payment" and "Next payment ›" (11 and 12 December), the month buttons named "‹ Sep" and "Nov ›", and "Continue" on a payment already done (12 December); the organization question is gone (D72). `Review` is archived.

## Purpose

The editor gives each payment its split lines: account, class and amount. The app suggests, shows why, and shows what the choice does to the donor's letter. Nothing counts until she confirms it.

The screen lists PayPal payments and checks. A check with one account arrives confirmed from the Record checks screen. A check marked "Split…" there arrives as "Needs your decision" and gets its split lines here (decision D44). A check shows its check number in place of the PayPal fee, has no PayPal links, and has no "Not income": a check is removed on the Record checks screen.

## Layout

The one-at-a-time view asks one question and offers answers. It is one column, at most 760 pixels wide. From top to bottom:

1. **Top line:** "‹ Sep October 2026 · 12 to do Nov ›", with a small "Filter" on the right.
2. **Progress bar:** a thin bar under the top line.
3. **"Saved." message,** only after a confirm.
4. **"‹ Previous payment" and "Next payment ›",** two small buttons on one line, for the payments she has seen.
5. **The payment,** as one card:
   1. Header: when, who and how much.
   2. The question, or a statement when the app has a suggestion, with the reason as one sentence under it.
   3. The answers, as radio cards. Each one says what it does to the letter.
   4. Actions: "Confirm", "Skip" and a small "More" menu. On a payment already done, opened with "‹ Previous payment", "Skip" reads "Continue": it goes on to the next payment to do.
   5. "Details", collapsed.

There is no "1 of 12" counter, and no row of menus for month, view and filter.

### Top line

- The heading is the month and the count: "October 2026 · 12 to do · 34 in all months". The first count is of the month's payments that are suggested or need a decision. The second is the number on the sidebar, and it is left out when the two are equal.
- The month buttons go to the nearest month that holds payments, and say which: "‹ Sep" and "Nov ›", with the year added when it is not the year shown ("Jan 2027 ›"). For a screen reader they are "Previous month, September 2026" and "Next month, November 2026". With no such month, the button shows only its arrow and is disabled. (Changed 12 December 2026: two pairs of plain arrows, for months and for payments, read as the same thing.)
- The default month is the earliest open month that has payments to do.
- The progress bar shows the share of the month's payments that are done (confirmed or not income), in the accent color on a gray track. It is decoration: the count in the heading says the same in words.

Order of the queue: payments that need a decision first, then suggested ones grouped by reason, each group by date.

### Previous and next payment

Added after the editor's check-in on 11 December 2026: she wants to go back to a payment she categorized or skipped, to compare it with another or to correct it.

- "‹ Previous payment" shows the payment she saw before this one, whatever she did with it: confirmed, skipped or marked as not income. "Next payment ›" goes the other way again. They work like the buttons of a web browser: going on to a payment she has not seen from an earlier one clears what was ahead.
- A payment opened with these buttons is shown even when "Show" in the filter does not list it, so a confirmed payment opens with "You categorized this $90.00" and can be changed. After she confirms it, the screen goes on to the next payment to do.
- The payments seen are remembered while the screen is open, for one month and one filter. Changing the month or the filter starts again.
- A button with nowhere to go is disabled. In the Table view the line is not shown: the table already lists every payment.

### Opening one payment

Home opens the screen at one payment for a possible duplicate donor (`home.md`). The address names the payment: `/categorize?payment=12`. The screen opens at that payment's month and shows the payment, even when "Show" in the filter does not list it, as "‹ Previous payment" does. Its header shows the possible match with "Same person" and "New donor". After she confirms it, the screen goes on to the next payment to do.

### Filter

"Filter" opens a small panel with two menus:

- **View:** "One at a time" (default) or "Table".
- **Show:** "To do" (suggested and needs your decision, the default), "Needs your decision", "Confirmed", "Not income", "All".

When "Show" is not "To do", the control names it ("Filter: Confirmed") and the top line counts those payments ("October 2026 · 30 confirmed").

## One at a time

### Header

Three short lines on the left, and the amount large on the right:

| Line      | Shows                            | Example                               |
| --------- | -------------------------------- | ------------------------------------- |
| 1 (small) | The date and the kind of payment | "Oct 14, 2026 · Subscription renewal" |
| 2 (large) | The payer                        | "Casey Example"                       |
| 3 (small) | The donor state, with its action | "Existing donor · Change"             |
| Right     | The amount                       | "$90.00"                              |

The kind of payment, in plain words:

| Payment                               | Text                      |
| ------------------------------------- | ------------------------- |
| PayPal payment with a subscription ID | "Subscription renewal"    |
| Any other PayPal payment              | "One-time PayPal payment" |
| Refund                                | "Refund"                  |
| Check                                 | "Check no. 902"           |

### Details

A collapsed section at the bottom of the card, under the actions. It holds what the editor rarely needs:

- "PayPal type" with the type and the time: "Subscription Payment · 9:02 Pacific".
- "Email" with the payer's email.
- "Transaction" with the ID and "Open in PayPal ↗".
- "PayPal fee $2.28 (does not change the contribution)".
- For a subscription payment: "Subscription" with the `I-` ID, then "Linked to Patron Subscription - Print" or "Not linked to a plan yet", and "Open subscription ↗".
- For a refund: "Refund of the $100.00 payment on Mar 3, 2026".
- "Source" with the source label: **Suggested**, **Linked plan**, **You decided** or **Imported from spreadsheet**.

A check shows its check number in the header and has no PayPal lines here.

"Details" opens by itself when the reason asks the editor to look something up in PayPal: an unknown PayPal type, or a recurring payment that matches no plan price. The statement has no note column, so "Open in PayPal" is how she reads a payer's note. Links open in the normal browser.

### Donor

Shown on line 3 of the header, under the payer's name:

| State                  | Text                                                                | Actions                    |
| ---------------------- | ------------------------------------------------------------------- | -------------------------- |
| Email matches a donor  | "Existing donor"                                                    | "Change"                   |
| Created by this import | "New donor"                                                         | "Change"                   |
| Same name, other email | "Possible match: Robin Placeholder (robin.placeholder@example.com)" | "Same person", "New donor" |

"Same person" adds the email to the existing donor.

"Change" opens a dialog, "Change the donor": a "Donor" menu of all donors by name, each with an email, and a last choice "A new donor named Margaret Example" (the payer's name). Buttons: "Change donor" and "Cancel". Under the menu: "Only this payment moves, with any refund of it. The payer's email stays with the donor it has now, so later payments from that email still go to that donor. If the payment is not confirmed yet, the app suggests its accounts again." A confirmed payment keeps its lines. "Change" is off in a closed month, and it is refused when a refund of the payment is in a closed month. A refund has no "Change": it shows "A refund keeps the donor of the payment it takes back." A donor made with "A new donor named ..." shows as "New donor". (Decision D38: moving the email too, or merging two donors, waits for the Donors screen.)

### The question

A heading, then the reason as one plain sentence under it. The heading is a question when the editor must decide, and a statement when the app has a suggestion. Nothing else sits beside it: the heading itself tells the status, and the source label is in "Details".

| Payment                                 | Heading                                                          |
| --------------------------------------- | ---------------------------------------------------------------- |
| Needs your decision                     | "What was this $90.00 for?"                                      |
| Suggested, one plan                     | "This looks like a renewal: Patron print subscription"           |
| Suggested, a price that two plans share | "This looks like a subscription at $39.00"                       |
| Suggested, one-time payment             | "This looks like a contribution"                                 |
| Suggested refund                        | "This looks like a refund of the $100.00 payment on Mar 3, 2026" |
| Needs your decision, refund             | "What does this refund of $40.00 take back?"                     |
| Confirmed                               | "You categorized this $90.00"                                    |
| Not income                              | "This $90.00 is marked as not income"                            |

The heading has no full stop. One more statement: "The app has a suggestion for this $90.00" for any other suggestion.

**Plan names.** A plan has two names. The short name ("Patron print subscription") is in plain words and fits in a sentence after "the". Headings, cards, the "Plan" menu and the reasons use it, so the screen has one name for a plan. The editor can change it on the Price list. PayPal's name of the plan ("Patron Subscription - Print") is only in "Details", where she matches it against PayPal (decision D46).

**Reasons are not stored as text.** The payment keeps the suggestion code and its values (plan, amounts, dates). The sentence is built when the screen shows it, so a new wording or a renamed plan shows on every payment at once (decision D48).

The reason gives the clue and never repeats the question. The exact texts:

| Case                                                               | Status              | Reason                                                                                                                                                                                |
| ------------------------------------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linked subscription, amount equals the plan price on that date     | Suggested           | "The PayPal subscription is linked to this plan, and $90.00 is its price."                                                                                                            |
| Linked subscription, other amount                                  | Needs your decision | "The Patron print subscription costs $90.00 on this date, but this payment is $85.00."                                                                                                |
| Unlinked subscription, amount equals one split                     | Suggested           | "$90.00 is the Patron print subscription price, which splits 50% subscription and 50% contribution." For a plan with no contribution: "$45.00 is the Basic print subscription price." |
| Unlinked subscription, amount equals two plans with the same split | Suggested           | "$39.00 is the price of the Basic PDF subscription and the International PDF subscription."                                                                                           |
| Unlinked subscription, two plans at the price split differently    | Needs your decision | "$39.00 is the price of the A and the B, which split differently."                                                                                                                    |
| Linked subscription, plan has no price on that date                | Needs your decision | "The Patron print subscription has no price on this date."                                                                                                                            |
| Unlinked subscription, no price match                              | Needs your decision | "Recurring payment of $50.00 matches no plan price."                                                                                                                                  |
| One-time payment                                                   | Suggested           | "One-time payment, no subscription."                                                                                                                                                  |
| One-time payment at a subscription price                           | Needs your decision | "$90.00 is the Patron print subscription price, but it came as a one-time payment, not a renewal."                                                                                    |
| Unknown PayPal type                                                | Needs your decision | "PayPal type not recognized."                                                                                                                                                         |
| No Transaction ID                                                  | Needs your decision | "No PayPal transaction ID."                                                                                                                                                           |
| Not in US dollars                                                  | Needs your decision | "Payments in other currencies are not supported yet." Confirm stays disabled.                                                                                                         |
| Refund, original found                                             | Suggested           | "Refund of the $100.00 payment on Mar 3, 2026. It takes back the same accounts."                                                                                                      |
| Refund, original not found                                         | Needs your decision | "Refund of a payment that is not in the app."                                                                                                                                         |
| Refund of an earlier year, letter sent                             | Needs your decision | "Refund of a 2025 payment. The 2025 letter was already sent."                                                                                                                         |
| Partial refund of a split payment                                  | Needs your decision | "Partial refund of a split payment. Choose which line it reduces."                                                                                                                    |
| Payment out (D78)                                                  | Needs your decision | "Payment out of the PayPal balance. Choose the expense account."                                                                                                                      |

When confirming will link a subscription, the reason adds: "Confirming also links this subscription to Patron print subscription, so renewals match automatically." A link: "See price list".

### The answers

Radio cards under the reason, one below the other. One can be chosen at a time. Each card has three parts:

- **What it is,** in plain words. The suggested answer also carries a small "Suggested" mark.
- **A small second line with the accounts:** "400 Subscriptions $45.00 · 420 Contributions- Individuals $45.00".
- **On the right, what it does to the letter:** "$45.00 on Casey's letter" or "Not on a letter".

The cards replace the quick-choice buttons and the separate "Effect on the letter" panel.

| Card                                                          | Shown when                                                                                  | On the letter                | Accounts                            |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------- | ----------------------------------- |
| "Patron print subscription"                                   | The amount equals a plan price. One card for each split, under the plan's short name.       | "$45.00 on Casey's letter"   | 400 $45.00 · 420 $45.00             |
| "A recurring contribution"                                    | A recurring payment that matches no plan price. Listed first, in place of "A contribution". | "$50.00 on Casey's letter"   | 420 $50.00                          |
| "A contribution"                                              | Unless one of the two cards that replace it is shown                                        | "$90.00 on Casey's letter"   | 420 $90.00                          |
| "A contribution from a meeting or organization"               | Always, right after "A contribution" (decision D72)                                         | "$90.00 on the letter"       | 420.2 $90.00                        |
| "A subscription only"                                         | Always                                                                                      | "Not on a letter"            | 400 $90.00                          |
| "A book purchase"                                             | Always                                                                                      | "Not on a letter"            | 465 $90.00                          |
| "The same accounts, taken back"                               | A refund whose payment is in the app. Listed first.                                         | "-$100.00 on Casey's letter" | The payment's lines, negative       |
| One card per active expense account, under the account's name | A payment out only, in place of every card above (D78)                                      | "Not on a letter"            | 630.41 -$49.00                      |
| "Something else…"                                             | Always, last                                                                                | Empty until she enters lines | "Split it across accounts yourself" |

Rules:

- A card is shown only when it applies, and never when a card above it has the same lines. A payment gets at most five cards, then "Something else…".
- A plan with no contribution part (a Basic subscription at $45.00) gets a card under its short name, in place of "A subscription only". When two such plans share the price, the card stays "A subscription only".
- The suggested answer is chosen already. Confirm then takes one key.
- A payment that needs a decision has no answer chosen, and "Confirm" is disabled until she chooses one.
- The chosen card has a thicker border and a tinted background, as well as the filled radio button.
- The words use the donor's first name and no "her" or "his": the app does not know the donor's pronouns. With no donor: "on the letter".
- A payment out (money that left the PayPal balance, D78) has no donor. Its heading is "What was this payment out of $49.00 for?", its kind in the header is "Payment out", and its cards are the expense accounts. Confirm refuses an income account for it (example A14).
- A payment whose lines fit none of the cards (a split she entered earlier, for example) opens with "Something else…" chosen and its lines shown.

Under the cards, one small line for the chosen answer: "Casey's 2026 total with this payment: $45.00." The total counts the contributions of the donor's other confirmed payments of the tax year, plus this answer. It counts every contribution account, 420.2 included. It is not shown for a payment with no donor.

### Something else

Choosing "Something else…" opens the split editor under the cards. It is not shown otherwise, and neither is an empty table or "No lines yet".

**Split lines** table: Account, Class, Amount, On the letter.

- Account: a menu of active income accounts, shown as "420 · Contributions- Individuals". For a payment out, the active expense accounts only.
- Class: a menu of active classes. It starts with the account's default class.
- Amount: typed as dollars. Parsed without floating-point numbers.
- On the letter: read-only, from the account's letter role: "Contribution", "Subscription value", "Not on the letter", "Contribution from an organization".
- "+ Add a line" and a remove button per line. At least one line.
- "Left to assign: $0.00". When it is not zero it is shown as an error with an icon and text, not by color alone: "The lines add up to $45.00, not $90.00. Add a line for the other $45.00, or choose another answer above." Confirm is disabled (example B10).
- The editor starts with the lines of the answer that was chosen before, so a small change does not mean typing everything again.

### Linking a subscription

Shown for a subscription ID that is not linked: a "Plan" menu, filled in when the price points to one plan. When two plans share the price, the menu is empty and optional: the split does not wait for it (example B3), and the payment stays on the Home list "New PayPal subscriptions need a plan". For a recurring payment that matches no price, the menu also offers "New plan…".

### Actions

- **Confirm** is the only main button. The label says what will happen: "Confirm", or "Confirm and link subscription". ⌘↩ (Cmd+Enter) confirms from anywhere. Plain Enter confirms only when the focus is not in a field or a menu, so typing an amount and pressing Enter never confirms by accident.
- **Skip** (secondary): moves on and leaves the payment as it is.
- **More** (a small menu), shown only when it has an action:
  - "Not income", not for a check: marks the payment as excluded. It leaves the queue and can be restored from the filter.
- Hint beside the buttons: "⌘↩ confirms".

The line of actions stays in view at the bottom of the window while the answers scroll, so "Confirm" can be seen without scrolling as soon as a payment opens, at the smallest window too (1024 × 700). It has the card's background, so the answers pass under it.

After Confirm: the next payment is shown, with the message "Saved." and "Undo" above the card. Undo puts the payment back as it was, and removes the subscription link if this confirm created it. When other payments in the month have the same suggestion reason, the message adds: "14 more payments in October look the same." with "Review and confirm all 14". The message stays on the next payment until she acts again.

### Bulk confirm

"Review and confirm all 14" opens a list: date, payer, amount and the split, with a checkbox per row, all ticked. Buttons: "Confirm 14 payments" and "Cancel". One "Undo" message takes back the whole step. Similar means the same month and the same suggestion reason (`SPEC.md` 5.1). The groups come from the stored suggestion code and plan ID, never from the reason text, so a wording change cannot split or merge groups. Undo also removes the links the step created. Payments that need a decision are never in a bulk confirm.

## Table view

One row per payment: date, payer, amount, the split in short ("400 $45.00 + 420 $45.00"), the source label and the status in words. The "View" menu in "Filter" switches between "One at a time" and "Table". The table follows the month and the filter, in the order of the queue. The line above it reads "November 2026 · 12 payments".

The payer's name is a button that opens the payment in the one-at-a-time view. Rows that share a suggestion reason can be ticked and confirmed together: after the first tick, only suggested payments with the same reason can be ticked. "Review the 3 ticked" opens the same list as bulk confirm, and one "Undo" takes the step back. Payments that need a decision cannot be ticked.

## States

| State                           | What the screen shows                                                                                                                                                                                                                                                   |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nothing imported yet            | "No payments yet. Import a PayPal file to start." with a button to Import                                                                                                                                                                                               |
| Everything in the month is done | "October is done: all 84 payments are categorized." Then the next step for the month as the main button, in the words of Home: "Next step: record the October checks". With no step left for the month: a button to the next month that has work. Always a link to Home |
| The month is closed             | Payments are read-only: "November is closed. Reopen it from Home to change a payment."                                                                                                                                                                                  |
| The payment is in a sent letter | Read-only: "This payment is in a letter that was sent."                                                                                                                                                                                                                 |
| A save fails                    | "This could not be saved. Nothing was changed." with the reason. The form keeps what was typed                                                                                                                                                                          |

A confirmed payment in an open month can be opened and changed. Saving keeps it confirmed, with the source label "You decided".

## Accessibility

- Every action works from the keyboard. Focus moves to the next payment's heading after Confirm.
- The answers are one group of radio buttons with the hidden name "What the payment was for". The arrow keys move between them, and each one is read with its accounts and its effect on the letter.
- The progress bar is hidden from screen readers: the heading gives the count.
- "Details", "Filter" and "More" say whether they are open.
- Messages such as "Saved." and the remaining amount are announced to screen readers.
- Status and errors always have text or an icon, never color alone.
- Colors come from the theme tokens, in both themes.

## Differences from the canvas

Compared with the artboard `CategorizeV2` on 3 December 2026. The artboard now uses the built wording: the plan's short name in the heading and on the card, the reasons of `examples.md` section B, the account names from Settings, the year total under the chosen answer, and "Saved." after a confirm.

- "Details" on the screen also holds the source label.
- Built, not on the artboard: the possible-match question, refunds, checks, the read-only states, the Table view and bulk confirm.
- The app's fixtures use the fake rows in `tests/fixtures/`.
