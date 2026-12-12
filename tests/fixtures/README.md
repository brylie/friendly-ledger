# fixtures

Fake data only. This repository is public: never put a real PayPal export, bank sheet, donor list or letter here. Use made-up names, `example.com` emails and made-up IDs.

- `paypal-statement.csv`: a PayPal statement as downloaded (`docs/SPEC.md` section 4.1): `MM/DD/YYYY` dates and two-decimal amounts. 42 rows.
- `paypal-statement-excel.csv`: the same rows after Excel saved the file again: `M/D/YY` dates, amounts without decimals, 30 rows of only commas at the end, and one Transaction ID turned into a number (row 29).

The Description values other than "Subscription Payment" are guesses. PayPal does not document the values a statement uses, and the editor's real list is not known yet.

What the rows cover:

| Rows                             | Case                                                                                                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1, 2, 7 to 9, 12, 23, 24, 26, 27 | Subscription payments at 2026 prices, not linked yet (Patron, Basic, Low-income, International)                                                       |
| 3, 14, 35                        | One $15 monthly plan, three payments with the same subscription ID. Row 3 has a gross with no decimals (`15`)                                         |
| 25                               | A second $15 monthly plan, another payer                                                                                                              |
| 22                               | A subscription payment of $50.00, which matches no price                                                                                              |
| 4, 11, 29                        | One-time payments from people                                                                                                                         |
| 5, 28                            | One-time payments at a subscription price ($90.00, $45.00)                                                                                            |
| 6, 37                            | Payers whose names look like organizations                                                                                                            |
| 13, 39                           | Other income types (Website Payment, Mobile Payment)                                                                                                  |
| 15, 33                           | A refund of row 4, and a chargeback of row 7                                                                                                          |
| 16 to 18                         | A payment in EUR and its two currency conversion rows                                                                                                 |
| 19, 20                           | Description values the app does not know: one positive, and a negative fee adjustment (a payment out, D78)                                            |
| 21                               | A row with no Transaction ID                                                                                                                          |
| 30                               | An amount with a thousands separator (`"1,250.00"`)                                                                                                   |
| 31, 32                           | A known payer with a second email, and an email with different capitals                                                                               |
| 10, 34, 36, 38                   | Rows that are not money in: withdrawals with fake Bank Name and Bank Account values, a hold and its reversal                                          |
| 40, 41                           | December 31 at 23:30 and at 23:45, both in tax year 2026. No payment is in the next year, so a seeded database opens Donors and letters on 2026 (#56) |
| 42                               | A payment out with an income Description value: Express Checkout Payment, -$49.00, to a web host, after the December 31 rows (D78)                    |
