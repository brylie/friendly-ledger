# Friendly Ledger

[![Latest release](https://img.shields.io/github/v/release/WesternFriend/friendly-ledger?label=release)](https://github.com/WesternFriend/friendly-ledger/releases/latest)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue)](LICENSE)
![macOS 27 or later, Apple silicon](https://img.shields.io/badge/macOS-27%2B%2C%20Apple%20silicon-lightgrey)

Friendly Ledger is a Mac app for [Western Friend](https://westernfriend.org), a small Quaker magazine. It helps the editor categorize each month's PayPal payments and checks, and make the year-end contribution letters for donors. It works offline, and the records stay on the editor's Mac.

## Why it exists

Every month, the editor reads each PayPal payment and types it into a spreadsheet for the bookkeeper. In January, the same payments are read again to write a thank-you letter to each donor. The same decision is made twice, by hand, and typing mistakes creep in.

Friendly Ledger makes each decision once. The editor imports the PayPal statement, confirms how each payment is split between a subscription and a contribution, and records the checks. That one record then gives the bookkeeper the sheet they already know, and gives each donor a letter with their contribution total for the year.

## Who it is for

- **The editor** uses the app a few times a month. No accounting background is needed: every suggestion says why it was made.
- **The board** can see what the app does with donor data, and that it stays with the organization.
- **The bookkeeper** gets the same coded PayPal sheet as before, in the same layout.
- **Donors** can read below what is stored about them and where.
- **Developers and coding agents** who want to help will find the setup in [CONTRIBUTING.md](CONTRIBUTING.md).

The app is built for Western Friend only (decision D70). The code is public so anyone can see how it works. Other organizations are welcome to read it or adapt it under the license, but it is not a general product.

## What it does

### Each month

1. **Import the PayPal statement.** Choose the month's CSV file. The app shows what is new, what was already imported and what is not money in. Nothing is saved until you choose "Import", and an import can be undone.
2. **Categorize payments.** Most payments come with a suggestion and a plain reason, such as a known subscription plan. You confirm it, or change the split lines. Several payments that are alike can be confirmed together. Nothing is categorized without you.
3. **Record checks.** Type each deposit from the bank statement, one check at a time. The app adds them up and, if you type the deposit from the bank statement, compares the two.
4. **Close the month.** See the totals by account, then export the coded PayPal sheet (.xlsx) for the bookkeeper.

### Each January

5. **Year-end letters.** The app lists who gets a letter and their contribution total. A checklist shows what to finish first. Preview each letter, export them as PDFs to print, and mark each one as sent. A sent letter is locked.
6. **Export the year.** Save every categorized payment of the year in one .xlsx file.

### All year

- **Donors.** A list of everyone who paid, with a page for each person and an optional mailing address. Two records for the same person can be merged, and the merge can be undone.
- **Backups.** Copies of the records go to an external drive and an iCloud Drive folder you choose. Home shows when a backup needs a look.
- **Updates.** The app says when a new version is ready and installs it only when you click "Install and restart".

## Privacy and your data

- **The records live on the Mac.** They are in one database file on the editor's computer. Backups go only to the folders the editor chooses.
- **No account and no tracking.** There is no cloud service, no analytics and no crash reporting.
- **Little network use.** The app checks GitHub for a new version when it starts and when you ask. Links you click, such as "Open in PayPal", open in your browser. Nothing else goes over the internet.
- **Less is stored.** The app never stores bank account numbers, card numbers or government ID numbers, even when the PayPal file has them.
- **The disk is encrypted by macOS.** Turn on FileVault to protect the records at rest.
- **The code has no real data.** This repository is public, so every name, email and amount in it is invented.

The details, and the rules every new feature is checked against, are in [the privacy page](docs/privacy.md).

## Install

1. Download the `.dmg` file from the [latest release](https://github.com/WesternFriend/friendly-ledger/releases/latest).
2. Open it and drag Friendly Ledger to your Applications folder.

You need a Mac with Apple silicon and macOS 27 or later. The app is signed and notarized by Apple, so it opens without a security warning. Each release also lists the file's SHA-256 checksum, if you want to verify the download. After the first install, the app offers new versions itself.

## Where it stands

Friendly Ledger is in active use and testing before version 1.0. The monthly routine, donors, backups, updates and the year-end letters are built. The editor starts entering real records with version 1.0.

Not built, on purpose:

- A first-time import of earlier years. Earlier months are imported one statement at a time (decision D71).
- Sending email. Letters are PDFs to print.
- A connection to the PayPal API. The app reads the CSV statement.
- More than one user or computer.
- Unusual cases, such as other currencies or group orders. These go to "Needs your decision" with a plain reason, and the editor handles them by hand.

The letter wording is waiting for a review by the organization's accountant. The plans for each stage are in the [GitHub milestones](https://github.com/WesternFriend/friendly-ledger/milestones). What changed in each version is in the [release notes](https://github.com/WesternFriend/friendly-ledger/releases).

## Built with

[Tauri 2](https://tauri.app), [SvelteKit](https://svelte.dev/docs/kit) and SQLite. The app is a static page in a Tauri window, with no server. The rules for money, matching and letters are plain TypeScript, with tests for each worked example.

## Documentation

| Read this                                              | For                                                          |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| [CONTRIBUTING.md](CONTRIBUTING.md)                     | Setting up, running and checking the app                     |
| [AGENTS.md](AGENTS.md)                                 | The rules every change follows, for people and coding agents |
| [docs/SPEC.md](docs/SPEC.md)                           | What the app does and why: domain rules, data and scope      |
| [docs/month-in-the-life.md](docs/month-in-the-life.md) | Who uses the app and what a normal month looks like          |
| [docs/screens/](docs/screens/README.md)                | What each screen shows and does                              |
| [docs/examples.md](docs/examples.md)                   | Worked examples with exact results, turned into tests        |
| [docs/glossary.md](docs/glossary.md)                   | The one word to use for each idea                            |
| [docs/decisions/](docs/decisions/)                     | Each decision and the reason for it, one file each           |
| [docs/privacy.md](docs/privacy.md)                     | What is stored, where, and when the network is used          |
| [docs/release.md](docs/release.md)                     | How a release is built, signed and published                 |

## License

[Apache License 2.0](LICENSE).
