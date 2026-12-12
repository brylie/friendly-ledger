# Agent instructions

Read `docs/SPEC.md` before making changes. It holds the product decisions, domain rules and v1 scope from the design phase. The exported design canvas (`docs/design/design.html`) shows the screens. If the project is not set up yet, follow `docs/SCAFFOLD.md` first.

Also in `docs/`:

- `examples.md`: worked examples with exact expected results. Turn them into tests. If code and an example disagree, the example is right.
- `glossary.md`: the one word to use for each idea in UI text and code names (for example "contribution", never "gift").
- `decisions/`: decisions already made and why, one file each (`D23.md`). Do not reverse one without asking the human.
- `screens/`: what each screen shows and does (fields, states, messages). Build a screen from its page here, not from the canvas alone. `screens/README.md` lists each screen with its route, spec page and artboard.
- `month-in-the-life.md`: who uses the app and what a normal month looks like.
- `release.md`: checklists for releases.
- `privacy.md`: what data may be stored and when the network may be used. Check new features against it.
- `eslint.md`: why each lint rule exists. `eslint.config.js` is the source of truth.

Project skills in `.agents/skills/` hold the steps for common jobs: `add-migration`, `example-to-test`, `fake-data`, `ui-copy`, `ux-review`, `paypal-statement` and `release-prep`. Load the one that fits before you start.

Key rules:

- This repository is public. Never commit personal or financial data. Fixtures use fake data only.

- Run commands through `mise exec --` so tool versions match (for example `mise exec -- npm run test`). The versions are pinned in `mise.toml`.
- SvelteKit 3 runs as a static SPA (`adapter-static`, `ssr = false`). No server routes or form actions: the app ships inside Tauri.
- SvelteKit 3 has no `svelte.config.js`: its options are in `vite.config.ts`. The import alias is `#lib` with the file extension (`#lib/db/settings.ts`), not `$lib`.
- Money is stored as integer cents. No `parseFloat` or `.toFixed()`: use `toCents()` and `formatCents()` from `src/lib/domain/money.ts`.
- Only `src/lib/db/` imports the SQL plugin. `src/lib/domain/` stays pure: no Svelte, no Tauri, no database.
- A screen with more than trivial state keeps it in `src/lib/screens/<screen>.svelte.ts`, tested against `test-sql.ts`; the page is the view (D83). A file over 500 lines fails lint: split it.
- No network calls (`fetch`, `WebSocket` and so on) and no `console` in app code. See `docs/privacy.md`.
- `npm run lint` enforces the three rules above (`eslint.config.js`). Run lint, check and tests before finishing a change. Fix the code, do not switch a rule off. `mise exec -- hk check --all` runs all of them, with the spelling, prose and secret checks (`hk.pkl`).
- Tax year is assigned in the payment's own time zone (America/Los_Angeles for PayPal).
- Migrations are append-only. Never edit a released migration. They become frozen at the first release tag (`v` and a semantic version without a pre-release part, such as `v1.0.0`: D56); before that, edit them and run `npm run db:reset` (it deletes only this checkout's debug database, `friendly-ledger-dev-<folder>.db`, D75).
- Never change the Tauri `identifier` once set.
- Suggestions are never applied silently: show a reason and let the user confirm.
- Dark mode is the default theme. Use the color tokens from `SCAFFOLD.md` step 9, never hard-coded colors. Letters and PDFs are always light.
- A screen has three sides that must agree: its artboard on the canvas, its page in `docs/screens/` and its route in the app. Change the spec page first, then the app. A new screen gets its own page and a line in `docs/screens/README.md`. Update the "Where it stands:" line on the screen's page in the same commit, and say in your report what the artboard still needs.
- UI copy is plain language with short, direct sentences. Avoid accounting jargon without a short explanation.
- When something in `SPEC.md` is listed as an open question, keep it configurable instead of guessing.
- Keep the app simple. Few people maintain it, with little time. Build only what an issue or a spec page asks for, in the smallest way that does it. No extra settings, states, buttons or helpers based on a guess about what might be needed. If something more seems needed, write it in your report as a question for the human; do not build it. Prefer a manual step over automation until real use shows the need (decisions D62 and D71).
- MVP boundary: a case the main flow does not need goes to "Needs your decision" with a plain reason, and the editor handles it by hand. No automation, special logic or new examples for it (other currencies, unusual refunds, group orders, unusual PayPal types). The refund code is frozen. Ask the human before starting work that is not in the build order. See "MVP boundary" in `SPEC.md`.
