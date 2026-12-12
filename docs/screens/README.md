# Screens

One page for each screen: what it shows and does, with its fields, states and exact messages. Build a screen from its page here, not from the canvas alone.

## Three sides that must agree

Each screen exists three times: as an artboard on the design canvas, as a spec page in this folder, and as a route in the app. The three must say the same thing.

- **The spec page leads.** Change it first, then the app and the artboard.
- **One artboard, one spec page, one route.** A screen that gets its own route gets its own page and its own artboard.
- **A difference is written down.** While one side is behind, the spec page's "Where it stands:" line says which, and the page lists what differs under "Differences from the canvas".
- Each spec page names its artboard in a line that starts with "Design:".

The canvas is kept outside this repository. `docs/design/design.html` is an export of it and can be older than the canvas. An artboard is named by its file on the canvas, without the ending: `PriceList`.

## A change saved, a screen not updated

After a change is saved, the screen reads the records again to show it. When that read fails, the change is still saved, so the message must not say "Nothing was changed". It gives what was done, then "This screen could not be updated. Open it again to see the change." For example: "Saved. This screen could not be updated. Open it again to see the change." This holds on every screen.

## The screens

Each spec page says where it stands in a line that starts with "Where it stands:", right under its "Design:" line. When a screen changes, update that line in the same commit. This list changes only when a screen is added or removed.

- **Home**: route `/`, page `home.md`, artboard `Main`.
- **Import**: route `/import`, page `import.md`, artboard `Import`.
- **Categorize**: route `/categorize`, page `categorize.md`, artboard `CategorizeV2`.
- **Record checks**: route `/checks`, page `checks.md`, artboard `Checks`.
- **Settings**: route `/settings`, page `settings.md`, artboard `Settings`.
- **Price list**: route `/settings/prices`, page `price-list.md`, artboard `PriceList`.
- **Donors**: route `/donors`, page `donors.md`, no artboard yet.
- **Donor**: route `/donors/12`, page `donor-detail.md`, no artboard yet.
- **Year-end letters**: route `/letters`, page `letters.md`, artboard `Letters`.
- **Letter preview**: route `/letters/2026/12`, page `letter-preview.md`, artboard `LetterPreview`.
- **Close month**: route `/close`, page `close-month.md`, artboard `CloseMonth`.
- **First-time setup**: route `/setup`, no page yet, artboard `SetupImport`. Not in v1 (D71): the earlier months are categorized in the app. The route is a placeholder.
- **A new version is ready**: no route (a message at the top of any screen), page `update.md`, no artboard yet.
- **Records cannot be opened**: no route (it replaces any screen), page `database-problem.md`, no artboard yet.
