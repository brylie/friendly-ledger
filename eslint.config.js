import prettier from 'eslint-config-prettier';
import path from 'node:path';
import js from '@eslint/js';
import vitest from '@vitest/eslint-plugin';
import regexp from 'eslint-plugin-regexp';
import sonarjs from 'eslint-plugin-sonarjs';
import svelte from 'eslint-plugin-svelte';
import unicorn from 'eslint-plugin-unicorn';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore');

const NO_NETWORK = 'No network calls from app code. See docs/privacy.md, "Network use".';

// Only the db layer talks to SQLite (docs/decisions/D3.md).
const SQL_PLUGIN = {
	name: '@tauri-apps/plugin-sql',
	message: 'Only src/lib/db/ talks to SQLite. Import from #lib/db/ instead.'
};

export default defineConfig(
	includeIgnoreFile(gitignorePath),
	js.configs.recommended,
	ts.configs.strictTypeChecked,
	ts.configs.stylisticTypeChecked,
	svelte.configs.recommended,
	/** @type {import('eslint').Linter.Config} */ (sonarjs.configs?.recommended),
	regexp.configs['flat/recommended'],
	prettier,
	svelte.configs.prettier,
	{
		languageOptions: {
			parserOptions: { projectService: true },
			globals: { ...globals.browser, ...globals.node }
		},
		rules: {
			// typescript-eslint strongly recommend that you do not use the no-undef lint rule on TypeScript projects.
			// see: https://typescript-eslint.io/troubleshooting/faqs/eslint/#i-get-errors-from-the-no-undef-rule-about-global-variables-not-being-defined-even-though-there-are-no-typescript-errors
			'no-undef': 'off'
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
		languageOptions: {
			parserOptions: {
				projectService: true,
				extraFileExtensions: ['.svelte'],
				parser: ts.parser
			}
		}
	},

	// General quality, plus the project rules from AGENTS.md, docs/SPEC.md and docs/privacy.md.
	{
		plugins: { unicorn },
		rules: {
			eqeqeq: 'error',
			'no-eval': 'error',
			'no-new-func': 'error',
			'@typescript-eslint/no-implied-eval': 'error',
			// Logs can leak donor names and amounts.
			'no-console': 'error',
			complexity: ['warn', 12],
			'max-depth': ['warn', 4],
			'max-params': ['warn', 4],
			// Long files are hard to read and change. A file over the limit is split, not excused (D83).
			'max-lines': ['error', { max: 500, skipBlankLines: true, skipComments: true }],
			'@typescript-eslint/consistent-type-imports': 'error',
			'@typescript-eslint/switch-exhaustiveness-check': 'error',
			// A forgotten await on a database write loses data without an error.
			'@typescript-eslint/no-floating-promises': 'error',
			// Numbers are safe in template strings. Everything else must be converted on purpose.
			'@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
			'unicorn/no-for-each': 'error',
			'unicorn/prefer-node-protocol': 'error',
			'unicorn/no-useless-undefined': 'error',
			'unicorn/prefer-string-replace-all': 'error',
			'unicorn/throw-new-error': 'error',
			'unicorn/no-negated-condition': 'warn',

			// Privacy: the app makes no network calls.
			'no-restricted-globals': [
				'error',
				{ name: 'fetch', message: NO_NETWORK },
				{ name: 'XMLHttpRequest', message: NO_NETWORK },
				{ name: 'WebSocket', message: NO_NETWORK },
				{ name: 'EventSource', message: NO_NETWORK }
			],
			'no-restricted-properties': [
				'error',
				...['window', 'globalThis', 'self'].flatMap((object) =>
					['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].map((property) => ({
						object,
						property,
						message: NO_NETWORK
					}))
				),
				{ object: 'navigator', property: 'sendBeacon', message: NO_NETWORK }
			],

			// Money is integer cents. Amounts go through src/lib/domain/money.ts, never floats.
			'no-restricted-syntax': [
				'error',
				{
					selector: "CallExpression[callee.name='parseFloat']",
					message: 'No floating-point money. Use toCents() from #lib/domain/money.ts.'
				},
				{
					selector: "CallExpression[callee.property.name='parseFloat']",
					message: 'No floating-point money. Use toCents() from #lib/domain/money.ts.'
				},
				{
					selector: "CallExpression[callee.property.name='toFixed']",
					message: 'No floating-point money. Use formatCents() from #lib/domain/money.ts.'
				}
			],

			'no-restricted-imports': ['error', { paths: [SQL_PLUGIN] }]
		}
	},
	{
		files: ['src/lib/db/**'],
		rules: { 'no-restricted-imports': 'off' }
	},
	{
		// Domain code stays pure, so the money and letter rules can be tested without the app.
		// This block replaces the rule above for these files, so it repeats the SQL plugin.
		files: ['src/lib/domain/**'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					paths: [SQL_PLUGIN],
					patterns: [
						{
							group: ['svelte', 'svelte/*', '@sveltejs/*', '$app/*'],
							message: 'Domain code must not depend on Svelte.'
						},
						{ group: ['@tauri-apps/*'], message: 'Domain code must not depend on Tauri.' },
						{
							group: ['#lib/db/*', '#lib/components/*'],
							message: 'Domain code must not import UI or database code.'
						}
					]
				}
			]
		}
	},
	{
		files: ['**/*.test.ts'],
		plugins: { vitest },
		rules: {
			...vitest.configs.recommended.rules,
			// The second argument is the message shown when the assertion fails.
			'vitest/valid-expect': ['error', { maxArgs: 2 }]
		}
	}
);
