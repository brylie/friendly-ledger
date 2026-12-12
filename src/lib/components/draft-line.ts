import type { PaymentLine } from '#lib/db/categorize-read.ts';
import { formatCents } from '#lib/domain/money.ts';

/** A line of "Something else…" in the payment editor, as the editor types it. */
export interface DraftLine {
	key: number;
	accountCode: string;
	classCode: string;
	amount: string;
	source: PaymentLine['source'];
}

/** "$1,250.00" as the text of an amount field: "1250.00". */
function amountText(cents: number): string {
	return formatCents(cents).replace('$', '').replaceAll(',', '');
}

let nextKey = 0;
export function draft(line: Omit<PaymentLine, 'source'>, source: PaymentLine['source']): DraftLine {
	nextKey += 1;
	return {
		key: nextKey,
		accountCode: line.accountCode,
		classCode: line.classCode ?? '',
		amount: amountText(line.amountCents),
		source
	};
}
