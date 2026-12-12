<script lang="ts">
	import '@fontsource/inter/400.css';
	import '@fontsource/inter/500.css';
	import '@fontsource/inter/600.css';
	import '@fontsource/source-serif-4/400.css';
	import '@fontsource/source-serif-4/400-italic.css';
	import '@fontsource/source-serif-4/600.css';
	import '#lib/styles/tokens.css';
	import '#lib/styles/ui.css';
	import favicon from '#lib/assets/favicon.svg';
	import { loadAppearance } from '#lib/appearance.svelte.ts';
	import { refreshTodo, todo } from '#lib/todo.svelte.ts';
	import { getDb } from '#lib/db/client.ts';
	import { openProblem, type OpenProblem } from '#lib/db/open-problem.ts';
	import UpdateNotice from '#lib/components/UpdateNotice.svelte';
	import { checkAtStart } from '#lib/updates.svelte.ts';
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// Shown in place of every screen when the database cannot be opened or updated
	// (docs/screens/database-problem.md).
	let problem = $state<OpenProblem | null>(null);

	onMount(() => {
		getDb().catch((error: unknown) => {
			problem = openProblem(error);
		});
		void loadAppearance();
		void refreshTodo();
		void checkAtStart();
	});

	const categorize = resolve('/categorize');
	const links = [
		{ href: resolve('/'), label: 'Home' },
		{ href: resolve('/import'), label: 'Import' },
		{ href: categorize, label: 'Categorize payments' },
		{ href: resolve('/checks'), label: 'Record checks' },
		{ href: resolve('/donors'), label: 'Donors' },
		{ href: resolve('/letters'), label: 'Year-end letters' },
		{ href: resolve('/settings'), label: 'Settings' }
	];

	function isCurrent(href: string): boolean {
		const path = page.url.pathname;
		return href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Friendly Ledger</title>
</svelte:head>

<div class="shell">
	<aside class="sidebar">
		<p class="app-name">Friendly Ledger</p>
		<nav aria-label="Main">
			<ul>
				{#each links as link (link.href)}
					<li>
						<a href={link.href} aria-current={isCurrent(link.href) ? 'page' : undefined}>
							{link.label}
							{#if link.href === categorize && todo.count > 0}
								<span class="count">
									{todo.count}<span class="visually-hidden">&nbsp;to do</span>
								</span>
							{/if}
						</a>
					</li>
				{/each}
			</ul>
		</nav>
	</aside>
	<main>
		<UpdateNotice />
		{#if problem}
			<section class="problem" aria-labelledby="problem-heading">
				<h1 id="problem-heading">{problem.heading}</h1>
				<div class="notice error" role="alert">
					{#each problem.lines as line (line)}
						<p>{line}</p>
					{/each}
				</div>
				<details>
					<summary>Details for the developer</summary>
					<pre>{problem.detail}</pre>
				</details>
			</section>
		{:else}
			{@render children()}
		{/if}
	</main>
</div>

<style>
	.shell {
		display: grid;
		grid-template-columns: 240px minmax(0, 1fr);
		min-height: 100vh;
	}

	/* Stays in view while the main content scrolls (#54). */
	.sidebar {
		position: sticky;
		top: 0;
		align-self: start;
		box-sizing: border-box;
		height: 100vh;
		overflow-y: auto;
		background: var(--surface);
		border-right: 1px solid var(--border);
		padding: 20px 12px;
	}

	.app-name {
		margin: 0 0 16px;
		padding: 0 12px;
		font-size: 16px;
		font-weight: 600;
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 2px;
	}

	a {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		border-radius: var(--radius);
		color: var(--text);
		text-decoration: none;
	}

	a:hover {
		background: var(--surface-2);
	}

	a[aria-current='page'] {
		background: var(--accent-soft);
		color: var(--accent-text);
		font-weight: 600;
	}

	.count {
		padding: 0 8px;
		border-radius: 999px;
		background: var(--warn-bg);
		color: var(--warn-text);
		font-size: 12px;
		font-weight: 600;
	}

	main {
		padding: 32px 40px;
	}

	.problem {
		max-width: 640px;
	}

	.problem .notice p {
		margin: 0 0 8px;
	}

	.problem .notice p:last-child {
		margin-bottom: 0;
	}

	.problem pre {
		white-space: pre-wrap;
		color: var(--text-muted);
	}
</style>
