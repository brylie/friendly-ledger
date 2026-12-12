# Screen: Donors

Status: built on 11 December 2026 for issue #23. Merging added on 12 December 2026 for issue #24.

Sources: `SPEC.md` sections 2, 4.4, 5.5, 6 and 7 (screen 11), decisions D17, D28, D33, D72, D76 and D84, and `glossary.md`.

Route: `/donors`. Sidebar label: "Donors".

Design: none yet. `SPEC.md` 7 lists the screen as "Not designed yet". There is no artboard.

Where it stands: Built (#23). Merging built (#24), checked in a debug build. No artboard yet.

## Purpose

The editor finds a donor and sees which donors need a look: those with no address and those marked "Possible match". A click opens the donor (`donor-detail.md`).

## Layout

From top to bottom:

1. Title "Donors".
2. A search field, labeled "Search by name or email".
3. The merge line (see "Merge two donors"), shown once a donor is selected.
4. The donor list.

## Tax year

The totals are for the year the Year-end letters screen starts on (`letters.md`, "Tax year"): last year, or else the latest year that holds payments. There is no year menu. Every donor is listed, whatever the year.

Decided on the human's behalf on 11 December 2026, for review: no year menu, because the issue asks only for "the year's contribution total" and the editor uses this list for the letters year. A menu can be added if real use needs one.

## Donor list

One row per donor, sorted by name. Donors that were merged into another donor are not listed.

| Column             | Shows                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Select             | A checkbox, labeled for screen readers "Select Robin Placeholder to merge". See "Merge two donors".                                              |
| Donor              | The name, as a link to the donor. Under it, the first email in small muted text.                                                                 |
| Notes              | The flags, as small rounded badges: "No address" in grey and "Possible match" in amber. Empty when neither applies.                              |
| 2026 contributions | The donor's contribution total for the year, the same amount as on the Year-end letters screen. `$0.00` when the donor has no contribution then. |

The flags:

- **No address:** the first address line is empty. The same rule as "Donors with no address" on the Year-end letters screen. A missing address is information only: it never blocks a letter (D17).
- **Possible match:** the import found another donor with the same name and another email (`SPEC.md` 5.5), and the editor has not answered yet. Only the donor the import marked shows the flag, not the donor it may match. This is the same rule as Home and Year-end letters, so the counts agree (decided on the human's behalf on 11 December 2026, for review). The editor answers on Categorize payments, with "Same person" or "New donor".

## Search

The list narrows as the editor types. A donor stays in the list when the text is part of the name or of one of the donor's emails. Upper and lower case do not matter. Leading and trailing spaces are ignored.

- No donor matches: "No donor matches "robin"."

## Empty and loading

- No donors yet: "No donors yet. Donors are added when you import a PayPal file or record checks."
- Loading: "Loading donors…"
- Error: "The donors could not be loaded. Nothing was changed." with "Try again".

## Merge two donors

One person can end up as two donors: one who paid from two emails, or a check typed under a second name. Merging makes them one donor, so the letter shows one total (`SPEC.md` 5.5).

### Selecting

The editor ticks two donors in the list. The search keeps the ticks, so she can search "robin", tick one, search "placeholder" and tick the other. When two are ticked, the other checkboxes are off until one is cleared.

The merge line above the list:

- One donor ticked: "Robin Placeholder is selected. Select one more donor to merge with." with "Clear".
- Two ticked: "Robin Placeholder and R. Placeholder are selected." with the button "Compare and merge" and "Clear".

### The dialog "Merge two donors"

"Compare and merge" opens a dialog with the two donors side by side, in the order of the list. Each column shows:

- The name, and under it the greeting, or "No greeting".
- The emails, one per line, or "No email".
- Every address field that is filled in, on as many lines as it has, or "No address" when all are empty. A city with no first address line is shown too, because the merge copies all address fields.
- "12 payments" and "2026 contributions: $250.00" (the same year and total as the list).
- Sent letters, one per line: "Letter for 2026 sent on Jan 12, 2027". Nothing when there is none.

Under the columns, two choices:

| Choice            | Options                                                   | Selected first                                                                     |
| ----------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Name and greeting | The name of each donor, with its greeting and first email | The first donor                                                                    |
| Address           | The address of each donor on one line, or "No address"    | The donor that has any address field. When both or neither have one, the first one |

Under the choices: "All emails and payments go to the donor whose name you keep. The other donor is no longer listed. You can undo this right after."

Buttons: "Merge donors" and "Cancel".

### What a merge does

In one save (D33):

- The donor whose name is kept stays. The other donor is merged into it (`donors.merged_into_id`): its row stays in the database for undo, and it is no longer listed anywhere.
- The other donor's emails, payments and PayPal subscription links move to the kept donor. Later payments from any of the emails match the kept donor.
- When the address of the other donor is chosen, it is copied to the kept donor. The kept donor's greeting stays with its name.
- A "Possible match" between the two donors is answered by the merge, and the flag goes away. A donor marked as a possible match of the other donor now points at the kept donor.
- A donor merged earlier into the other donor now counts as merged into the kept donor.
- Payments in a closed month move too. The donor is not part of a month's accounts, and duplicates show up at year end, when most months are closed (decided on the human's behalf on 12 December 2026, D84).

There is no organization answer to move: D72 removed the donor type.

Saved: the dialog closes, the ticks are cleared, the list reloads, and a message says "Robin Placeholder and R. Placeholder are now one donor: Robin Placeholder." with "Undo".

- Save failed: "The donors could not be merged. Nothing was changed." in the dialog.

### Undo

"Undo" in the message takes the merge back exactly: both donors with their own names, greetings, addresses, emails, payments, subscription links and possible matches, as they were before. Then the message says "The merge was undone."

Undo is offered for the last merge, while the editor stays on the Donors screen (`SPEC.md` 2: the last action has an "Undo" message, there is no undo history).

- Undo failed: "The merge could not be undone. Nothing was changed." "Undo" stays, so the editor can try again.
- The donors changed after the merge, for example one was merged again: "This merge cannot be undone any more." "Undo" goes away.
- The merge or the undo was saved, but the list did not load again: the message stays, with "Undo" after a merge, and under it "The list could not be loaded again. Open Donors again to see the changes." It never says "Nothing was changed."

### When the donors cannot be merged

When either donor has a sent letter, the dialog shows a warning and "Merge donors" is off: "Robin Placeholder has a sent letter. A sent letter keeps the donor it was sent to, so these donors cannot be merged." When both have one, the sentence names both: "Robin Placeholder and R. Placeholder have sent letters. …"

### Possible matches

A "Possible match" from an import is still answered on Categorize payments, with "Same person" or "New donor" (`categorize.md`). Home and the Year-end letters checklist keep their links there. The Donors screen does not ask the question again. Merging is for the duplicates the import could not see, such as a check typed under a second name.

## Not built here

- Sorting, filters other than the search, and exports.
- Donor type (person or organization): removed by D72.
