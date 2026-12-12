# Contributing to Friendly Ledger

Thank you for helping. Friendly Ledger is kept by a few people with little time, so the rules below keep it simple and safe.

## Before you start

- **Read [AGENTS.md](AGENTS.md).** It holds the rules for every change, for people and coding agents alike.
- **Read [docs/SPEC.md](docs/SPEC.md)** for what the app does and why.
- **Never commit real data.** This repository is public. Every name, email, ID and amount in fixtures, screenshots and docs is invented. See [docs/privacy.md](docs/privacy.md).
- **Build only what is asked for.** Work from an issue or a spec page, in the smallest way that does it. If something more seems needed, ask in the issue first.
- **Use the glossary words** from [docs/glossary.md](docs/glossary.md), such as "contribution" for money given with nothing in return.
- **Do not reverse a decision** in [docs/decisions/](docs/decisions/) without asking a maintainer.

## Set up (macOS)

You need:

- [mise](https://mise.jdx.dev/), which installs the pinned Node.js, Rust and check tools from `mise.toml`.
- Xcode Command Line Tools (`xcode-select --install`).

Then, in this folder:

```bash
mise install
```

```bash
mise exec -- npm install
```

If mise is not active in your shell, put `mise exec --` in front of each command below, so the pinned versions are used.

## Commands

- `npm run tauri dev`: run the desktop app with hot reload.
- `npm run test`: unit tests.
- `npm run check`: Svelte and TypeScript checks.
- `npm run lint`: Prettier and ESLint checks (`npm run format` fixes formatting).
- `npm run tauri build`: build the macOS app bundle.
- `npm run db:reset`: delete the development database, so the app builds it again from the migrations. Close the app first.
- `npm run fake:paypal`: write a fake PayPal statement to `fake-data/` for trying the import screen by hand. Add `-- --help` to see the options (month, number of months, Excel form, edge cases).

Before you finish a change, run every check, with the spelling, prose and secret checks:

```bash
mise exec -- hk check --all
```

Fix the code or the text. Do not switch a rule off.

### The development database

`npm run tauri dev` uses its own database file, `friendly-ledger-dev-<folder>.db`, named after the checkout's folder, so each worktree has its own. A new one is filled with the fake PayPal statement from `tests/fixtures/`, with its suggestions confirmed. The built app uses `friendly-ledger.db`. The reset script only knows the first one (D75). Each checkout also serves on its own port, worked out from the folder name, so several worktrees can run the app at once (D81).

## Code layout

- `src/lib/domain/`: pure TypeScript rules (money, parsing, matching, letters), fully unit-tested.
- `src/lib/db/`: the only code that talks to SQLite.
- `src/lib/screens/`: the state of each larger screen, tested against a test database (D83).
- `src/lib/components/`, `src/lib/styles/`: shared components and design tokens.
- `src/routes/`: one folder per screen.
- `src-tauri/`: the Tauri (Rust) shell and the SQLite migrations.
- `tests/fixtures/`: fake sample data.
- `scripts/`: small development scripts.
- `docs/design/`: the exported design canvas.

## Common jobs

Project skills in `.agents/skills/` hold the steps for common jobs. Examples are adding a migration, writing fake data, writing UI text and preparing a release. Coding agents load the one that fits before starting. They are plain Markdown, so people can follow them too.

## Pull requests

- One topic per pull request, linked to its issue.
- A screen change updates its page in `docs/screens/` first, then the app.
- Say in the description what you checked, and what you could not check.
- A maintainer reviews and merges. Releases are made by the maintainer (see [docs/release.md](docs/release.md)).

## App icon

The icon is drawn in `src-tauri/app-icon.svg`. After changing it, run `npm run tauri icon src-tauri/app-icon.svg` to rebuild the files in `src-tauri/icons/`. The command also creates `android/` and `ios/` folders there, which this project does not use.
