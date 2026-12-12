import { countTodo } from './db/categorize-read.ts';
import { appSql, type Sql } from './db/sql.ts';

const current = $state({ count: 0 });

/** How many payments still wait for the editor. Shown beside "Categorize payments". */
export const todo = {
	get count(): number {
		return current.count;
	}
};

/** Counts again. Call when the app starts and after anything that changes payments. */
export async function refreshTodo(sql: Sql = appSql): Promise<void> {
	try {
		current.count = await countTodo(sql);
	} catch {
		// The count is a hint. The Categorize screen reports a database it cannot read.
	}
}
