# Screen: Home

Status: built for the demo on 11 December 2026. Closing and reopening a month were added for issue #20 the same day. On 3 December 2026 the product owner clicked through it and asked for less on the screen: the content was right, but it repeated itself and gave empty months most of the space. The layout below is the result.

Sources: the design canvas (layout), `SPEC.md` section 7 and `glossary.md`. Where the canvas and the spec disagree, the spec wins. The differences are listed at the end.

Route: `/`. Sidebar label: "Home".

Design: artboard `Main` ("Home: month chips, current month, exceptions (dark)"). Compared on 3 December 2026: in step.

Where it stands: Built. "Open payment" for a possible duplicate donor opens that payment (#58, 12 December 2026): spec page and app in step. Artboard behind: "Open payment", "close and export", "Reopen", "Last backup" and "Backups need a look" (D74), and that its "Open Settings" opens Settings at Backups.

## Purpose

The editor sees where each month stands and what to do next.

## Layout

From top to bottom:

1. Title "Tax year 2026" with the line "Work through one month at a time. Letters go out in January."
2. The twelve months as one row of small chips.
3. The panel of the chosen month, which gets most of the space. It holds the checklist and the next step button.
4. "Needs your attention", for exceptions only.
5. The line "Last backup: Dec 11, 2026, 4:05 pm", or "No backup yet." when no folder holds a copy. It is the newest copy in the backup folders chosen in Settings (D74).

The tax year shown is the year of the earliest open month that holds payments. When there is no such month, it is this year.

## Months

One row of twelve chips. A chip shows a mark for the state and the short name of the month ("Oct"). Choosing a chip shows that month in the panel below. The chosen chip has a stronger border.

| State       | Mark | When                                                                |
| ----------- | ---- | ------------------------------------------------------------------- |
| Closed      | ✓    | The month is closed.                                                |
| In progress | ◐    | The month is open, and some of its work is done.                    |
| To do       | ●    | The month is open and holds payments, and none of them is done yet. |
| Not started | ○    | The month holds nothing.                                            |

A payment is done when it is confirmed or marked as not income. The mark has a different shape for each state, so the state does not depend on color. A screen reader hears the full name and the state: "October, to do, 12 to categorize".

The month chosen at the start is the earliest open month that holds payments. A month that is categorized but not closed still holds Home there, because closing is its next step. When every month with payments is closed, it is the month after the last month that holds anything.

## The month panel

Heading: the name of the month, "October", with its state beside it. No summary line follows: the checklist already says what waits.

Then the checklist, in the order the editor works. The next step button, under the checklist, follows the same order:

| Step                                  | Done when                                                  |
| ------------------------------------- | ---------------------------------------------------------- |
| Import the PayPal file                | The month holds a PayPal payment.                          |
| Categorize 12 payments                | The month holds payments and none is left to do.           |
| Record checks from the bank statement | A deposit batch with a deposit date in the month is saved. |
| Close month and export                | The month is closed. Shown with "After the steps above".   |

The checklist shows progress and holds no links, so nothing competes with the button:

| Step          | Mark | Text   |
| ------------- | ---- | ------ |
| Done          | ✓    | Normal |
| The next step | →    | Bold   |
| A later step  | ○    | Muted  |

A screen reader hears "Done:", "Next:" or "Later:" before each step.

The next step button sits under the checklist and is for the chosen month: "Next step: categorize 12 October payments". It offers the first step that is not done, in this order: the import, the categorizing, then the closing: "Next step: close and export October", which opens the Close month screen (`close-month.md`) for that month. The button does not offer recording checks, because a month can have no checks. The checklist still shows that step, and the Close month screen reminds the editor when the month has no deposit. When no month holds anything, the panel says "No payments yet" and the button says "Next step: import a PayPal file".

A closed month has no next step button. Under its checklist: "This month is closed and sent to the bookkeeper. Reopen it to change a payment." Then the button "Reopen October", which opens the month again at once with the message "October is open again." The other screens say "Reopen it from Home", so this button must stay.

## Needs your attention

Exceptions only: things the steps of a month do not cover. Payments to categorize are not listed here, because the checklist and the button already say so. A row is shown only when its count is above zero. Each row has a title with the count, one line of help and a button.

| Row                                             | Help                                                                                       | Counts                                                                        | Button          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | --------------- |
| "1 possible duplicate donor"                    | "Check whether they are the same person."                                                  | Donors with a "Possible match" that is not answered                           | "Open payment"  |
| "1 PayPal subscription is not linked to a plan" | "Its payment is confirmed, but two plans share the price. Choose the plan on the payment." | Subscription IDs with a confirmed payment in an open month and no plan        | "Open payments" |
| "1 deposit does not match the bank statement"   | "A missing check or a typing mistake is the usual cause."                                  | Saved deposit batches whose checks do not add up to the bank statement amount | "Open checks"   |
| "Backups need a look"                           | See below                                                                                  | One row, when one of the reasons below applies                                | "Open Settings" |

The help of the backup row is the first reason that applies:

| Reason                                                       | Help                                                                                      |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| No backup folder is chosen                                   | "No backup folder is chosen. Choose an external drive and an iCloud Drive folder."        |
| The last copy failed in a folder that was found              | "The last backup to “Backup drive” failed. Close the app to try again."                   |
| A chosen folder has no copy from the last 7 days, or no copy | "“Backup drive” has no copy from the last 7 days. Plug in the drive, then close the app." |

"Open payment" opens Categorize payments at the payment of a donor with a possible match that is not answered, so its card with "Same person" and "New donor" is the first thing she sees. With several, it opens the earliest payment. When she answers, the count goes down.

"Open Settings" opens Settings scrolled to its "Backups" section.

The folder is named by its last part ("Backup drive"). A drive that is not plugged in is not a failure, so it shows only when its newest copy is more than 7 days old. While a folder cannot be found, its newest copy is the last one the app made there.

A subscription whose payment is not confirmed yet is not listed: confirming the payment links it, so it needs no attention of its own.

Empty state, in one line: "Nothing needs your attention."

## Differences from the canvas

Compared with the artboard `Main` on 3 December 2026: in step.

- The artboard has the closed line, not the button "Reopen October", nor the next step "close and export".
- The artboard shows one row under "Needs your attention" as a sample. The three kinds of rows and the empty state above stand.
- Not on the artboard: the line "Last backup" and the row "Backups need a look" (D74).
- Not on the artboard: the panel "No payments yet", the loading state and the message when the database cannot be read.
