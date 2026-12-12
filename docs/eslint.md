# ESLint recommendations

The lint setup proposed during the design phase (2 December 2026), with the adjustments the code agent made when applying it. The live config in the repository (`eslint.config.js`) is the source of truth; this file explains why each part exists.

## Rulesets

| Package                 | Config                                       | Why                                                                                                                                                                                                                                                               |
| ----------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `typescript-eslint`     | `strictTypeChecked` + `stylisticTypeChecked` | Type-aware rules. Most valuable here: `no-floating-promises` (a forgotten `await` on a database write silently loses data), `switch-exhaustiveness-check` (every letter role and status is handled), `no-unnecessary-condition`, `restrict-template-expressions`. |
| `eslint-plugin-svelte`  | `recommended`                                | Svelte-specific bugs. Includes `svelte/no-at-html-tags`, which blocks `{@html}`, the main XSS risk when showing text from CSV files.                                                                                                                              |
| `eslint-plugin-sonarjs` | `recommended`                                | Maintainability: cognitive complexity, duplicate branches, identical functions, unused collections.                                                                                                                                                               |
| `eslint-plugin-regexp`  | `flat/recommended`                           | CSV and date parsing use regular expressions. Catches slow and wrong patterns.                                                                                                                                                                                    |
| `@vitest/eslint-plugin` | `recommended`                                | Tests that cannot fail, `.only` left in, missing assertions.                                                                                                                                                                                                      |
| `eslint-plugin-unicorn` | a selection only                             | Good rules, but the full set is very opinionated and conflicts with Svelte conventions.                                                                                                                                                                           |

**Not used:** `eslint-plugin-security`. It targets Node servers, and its main rule (`detect-object-injection`) flags almost every `obj[key]`, which teaches people and agents to ignore warnings. The project rules below cover this app's real risks.

## Project rules

These turn decisions in the docs into build failures:

1. **Only `src/lib/db/` may import the SQL plugin** (decision D3).
2. **`src/lib/domain/` stays pure:** no Svelte, no Tauri, no UI or db imports.
3. **No network calls in app code** (`docs/privacy.md`, "Network use").
4. **No `console`:** logs can leak donor names and amounts.
5. **No floating-point money:** no `parseFloat`, no `.toFixed()`. Amounts go through integer cents in `domain/money.ts`.
6. **No `eval`, `new Function`, or string `setTimeout`.**

## Proposed config (flat config)

Adapt import paths to the SvelteKit 3 scaffold (`#lib`).

```js
// eslint.config.js
import js from '@eslint/js';
import ts from 'typescript-eslint';
import svelte from 'eslint-plugin-svelte';
import sonarjs from 'eslint-plugin-sonarjs';
import regexp from 'eslint-plugin-regexp';
import vitest from '@vitest/eslint-plugin';
import unicorn from 'eslint-plugin-unicorn';
import globals from 'globals';

export default ts.config(
	{ ignores: ['build/', '.svelte-kit/', 'src-tauri/', 'node_modules/'] },

	js.configs.recommended,
	...ts.configs.strictTypeChecked,
	...ts.configs.stylisticTypeChecked,
	...svelte.configs.recommended,
	sonarjs.configs.recommended,
	regexp.configs['flat/recommended'],

	{
		languageOptions: {
			globals: { ...globals.browser },
			parserOptions: {
				projectService: true,
				extraFileExtensions: ['.svelte'],
				tsconfigRootDir: import.meta.dirname
			}
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts'],
		languageOptions: { parserOptions: { parser: ts.parser } }
	},

	// General quality
	{
		plugins: { unicorn },
		rules: {
			eqeqeq: 'error',
			curly: 'error',
			'no-eval': 'error',
			'no-implied-eval': 'error',
			'no-new-func': 'error',
			'no-console': 'error',
			complexity: ['warn', 12],
			'max-depth': ['warn', 4],
			'max-params': ['warn', 4],
			'@typescript-eslint/consistent-type-imports': 'error',
			'@typescript-eslint/switch-exhaustiveness-check': 'error',
			'@typescript-eslint/no-floating-promises': 'error',
			'unicorn/no-array-for-each': 'error',
			'unicorn/prefer-node-protocol': 'error',
			'unicorn/no-useless-undefined': 'error',
			'unicorn/prefer-string-replace-all': 'error',
			'unicorn/throw-new-error': 'error',
			'unicorn/no-negated-condition': 'warn',

			// Privacy: no network from app code (docs/privacy.md)
			'no-restricted-globals': [
				'error',
				{ name: 'fetch', message: 'No network calls. See docs/privacy.md.' },
				{ name: 'XMLHttpRequest', message: 'No network calls. See docs/privacy.md.' },
				{ name: 'WebSocket', message: 'No network calls. See docs/privacy.md.' }
			],

			// Money must go through integer cents
			'no-restricted-syntax': [
				'error',
				{
					selector: "CallExpression[callee.name='parseFloat']",
					message: 'Use toCents() from domain/money.ts.'
				},
				{
					selector: "CallExpression[callee.property.name='toFixed']",
					message: 'Use formatCents() from domain/money.ts.'
				}
			],

			// Only the db layer touches SQLite (decision D3)
			'no-restricted-imports': [
				'error',
				{
					paths: [{ name: '@tauri-apps/plugin-sql', message: 'Import from #lib/db/ instead.' }]
				}
			]
		}
	},

	// Exceptions
	{
		files: ['src/lib/db/**'],
		rules: { 'no-restricted-imports': 'off' }
	},
	{
		files: ['src/lib/domain/money.ts'],
		rules: { 'no-restricted-syntax': 'off' }
	},

	// Domain code stays pure
	{
		files: ['src/lib/domain/**'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['svelte', 'svelte/*', '@sveltejs/*'],
							message: 'Domain code must not depend on Svelte.'
						},
						{ group: ['@tauri-apps/*'], message: 'Domain code must not depend on Tauri.' },
						{
							group: ['#lib/db/*', '#lib/components/*'],
							message: 'Domain code must not import UI or db code.'
						}
					]
				}
			]
		}
	},

	// Tests
	{
		files: ['**/*.test.ts'],
		plugins: { vitest },
		rules: { ...vitest.configs.recommended.rules }
	}
);
```

## Adjustments made when applied

The code agent reported these differences from the proposal:

- **No `money.ts` exception:** the file does not use floats, so the ban applies there too.
- **`curly` left out:** the Prettier config switches it off.
- **Network ban widened:** also covers `window.fetch`, `EventSource` and `sendBeacon`.
- **Two rules relaxed:** numbers are allowed in template strings, and `expect` may take a failure message.
- **One rule renamed:** `unicorn/no-array-for-each` is now `unicorn/no-for-each`.
- **Domain purity also bans `$app/*`,** and repeats the SQL plugin ban, because that block replaces the general one for those files.

## File length

`max-lines` fails when a `.ts`, `.js` or `.svelte` file has more than 500 lines, not counting blank lines and comments (decision D83). Long files are hard to read and change, and a long page usually means its state belongs in a screen module (`src/lib/screens/`) or its markup in a component. A file that grows past the limit is split along a line that makes sense on its own, such as reading and changing, or one part of a screen. It is not excused with a comment that switches the rule off.

## Known friction

- `sonarjs/no-use-of-empty-return-value` reports `{@render name()}` when `name` is a snippet declared in the same component. A snippet is not an ordinary function, so the report is wrong. The rule is still on: components avoid local snippets for now (a child component or plain markup does the same job). Switching the rule off for `*.svelte` files is a decision for the human.

## Outside ESLint

- `tsconfig.json`: `"noUncheckedIndexedAccess": true` and `"exactOptionalPropertyTypes": true` (both applied). The first catches `rows[0]` being undefined, common when parsing CSV.
- Rust: `cargo clippy -- -D warnings` (in `hk.pkl`, pre-push).
- Dependencies: `npm audit` and `cargo audit` in CI, plus Dependabot on GitHub (not set up yet).
- Run lint in CI and in git hooks (`hk.pkl`), so agents cannot skip it.
