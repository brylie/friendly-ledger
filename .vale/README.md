# Vale rules

Prose checks for docs and UI text, run by `hk` on commit (see `hk.pkl`).

- `styles/FriendlyLedger/`: the project's rules. Each file starts with a comment saying why the rule exists.
- `styles/config/vocabularies/FriendlyLedger/accept.txt`: words Vale should accept.
- `styles/config/views/UiStrings.yml`: in the screen classes (`src/lib/screens/*.svelte.ts`), Vale reads only the text in strings. A string with no space that starts with a lowercase letter, `#`, `.` or `@` is taken for a code or a module path and skipped.
- Errors fail the commit; warnings are shown only.
- To allow one exception, wrap the text in `<!-- vale FriendlyLedger.RuleName = NO -->` and `<!-- vale FriendlyLedger.RuleName = YES -->`.

When `docs/glossary.md` changes, update `Glossary.yml` in the same commit.
