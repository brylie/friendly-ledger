# Screen: Donor

Status: built on 11 December 2026 for issue #23.

Sources: `SPEC.md` sections 4.4, 5.5, 6 and 7 (screen 11), decisions D17, D28 and D72, and `glossary.md`.

Route: `/donors/12`, the donor's ID. The page has no tax year: it shows all of the donor's payments (decided by the human on 11 December 2026, see "Payments"). Opened from the Donors screen (`donors.md`). The sidebar keeps "Donors" selected.

Design: none yet. `SPEC.md` 7 lists the screen as "Not designed yet". There is no artboard.

Where it stands: Built (#23). Sent letters added with #26. No artboard yet.

## Purpose

The editor sees one donor's emails, payments and letters, and fixes the name, the greeting and the optional address.

## Layout

From top to bottom:

1. "Back to donors".
2. The donor's name as the title. Under it, the flags from the Donors screen, each as a notice panel with a sentence (No address in the blue info panel, Possible match in the amber warning panel):
   - No address: "No address. The letter starts with the date and the greeting."
   - Possible match: "Possible match: Robin Placeholder has the same name and another email. Answer it on Categorize payments." The other donor's name is a link to that donor.
3. "Emails": every email of the donor, one per line. Read-only. "No email" when there is none (a donor from a check).
4. The form (below).
5. "Payments" (below).
6. "Letters" (below).

## The form

| Field          | Notes                                                                                              |
| -------------- | -------------------------------------------------------------------------------------------------- |
| Name           | Required. The name on the letter and in every list.                                                |
| Greeting       | Optional. Hint: "The letter says "Dear …,". Leave it empty to use the name."                       |
| Address line 1 | Optional. All address fields are optional and typed by hand (D17). They carry over to later years. |
| Address line 2 | Optional.                                                                                          |
| City           | Optional.                                                                                          |
| State          | Optional.                                                                                          |
| ZIP code       | Optional. Stored as `postal_code`.                                                                 |
| Country        | Optional.                                                                                          |

The button "Save changes". Spaces at the start and end are removed, and an empty field is stored as empty. The letter prints the address block only when the first address line is filled in (`SPEC.md` 4.4).

- Saved: "Saved." The title shows the new name.
- Name empty: "Type a name. Nothing was saved." The name field is marked.
- Save failed: "The changes could not be saved. Nothing was changed."

When the donor has a sent letter, a line above the button says: "A sent letter keeps the copy it was sent with. Changes here only change letters that are not sent yet."

## Payments

All of the donor's payments, grouped by tax year, newest year first. Within a year, newest payment first. A refund is listed in the tax year of the payment it takes back (D28), the same year rule as the Year-end letters screen. Payments of donors merged into this donor are included.

Decided by the human on 11 December 2026: the page has no tax year. With one year, it showed the Year-end letters year, which is last year for most of the calendar. A payment from last week would then not be on the page.

Each year has the heading "2026". Each payment shows its date, its amount, its status and its split lines. The status is in words: "Confirmed", "Suggested", "Needs your decision" or "Not income". A split line shows the account (`420 · Contributions- Individuals`), the class and the amount. A payment with no split lines yet shows "No split lines yet."

Each year ends with "Contribution total for 2026: $250.00." This is the amount on the Year-end letters screen and in the letter. Only confirmed payments count.

- No payments: "No payments yet."

## Letters

The donor's sent letters, newest year first. A letter is stored only when it is marked as sent on Year-end letters (D76). Each shows the year, the version and "Sent on Jan 12, 2027", with the link "Open letter" to the letter preview, which shows the stored copy. The version is "Contributions only" or "Includes a subscription".

A sent letter shows the line: "This letter keeps the copy it was sent with. Changes to the donor or to Settings do not change it."

The donor may get a letter for the year the Year-end letters screen starts on (`letters.md`, "Tax year") that is not stored yet. Then the list shows "2026: not sent yet." with the link "Open letter" to the letter preview. Other years get no such line.

When there is neither: "No letters yet."

## Loading and errors

- Loading: "Loading the donor…"
- Error: "The donor could not be loaded. Nothing was changed." with "Try again".
- Unknown ID, or a donor merged into another: "This donor is not in the app any more."

## Not built here

- Adding or removing emails, and notes.
- Merging donors: on the Donors screen (`donors.md`, "Merge two donors").
- Donor type (person or organization): removed by D72.
