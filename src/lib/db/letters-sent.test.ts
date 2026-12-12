// Runs Mark as sent (D76) against a real SQLite database with the real migrations: a sent
// letter keeps what it said, and its payments become read-only. All names are fake.

import { beforeEach, describe, expect, it } from 'vitest';
import { paragraphText } from '../domain/letter.ts';
import { listPayments } from './categorize-read.ts';
import { confirmPayments, markNotIncome } from './categorize.ts';
import { lettersToPrint, loadLetter, loadLetters, markLettersSent } from './letters.ts';
import { letterFixture } from './letters.test-helper.ts';
import { createTestSql, type TestSql } from './test-sql.ts';

type Fixture = ReturnType<typeof letterFixture>;

let sql: TestSql;
let donor: Fixture['donor'];
let lastId: Fixture['lastId'];
let pay: Fixture['pay'];

beforeEach(() => {
	sql = createTestSql();
	({ donor, lastId, pay } = letterFixture(sql));
});

describe('Mark as sent (D76)', () => {
	function setSigner(name: string): void {
		sql.run("UPDATE settings SET value = ? WHERE key = 'letter_signer_name'", [name]);
	}

	it('keeps the sent letter unchanged when the signer changes later', async () => {
		const casey = donor('Casey Sample', { street: '12 Fake Street' });
		pay({ donorId: casey, date: '2026-05-02', lines: [['420', 10_000]] });
		expect(await markLettersSent(sql, 2026, '2027-01-12')).toBe(1);
		// Robin's letter comes later and is not sent: a draft to compare with.
		const robin = donor('Robin Placeholder');
		pay({ donorId: robin, date: '2026-06-02', lines: [['420', 5000]] });

		setSigner('Sam Newsigner');
		const sent = await loadLetter(sql, 2026, casey, '2027-02-01');
		expect(sent?.sentAt).toBe('2027-01-12');
		expect(sent?.letter?.signerName).toBe('Caitlin Churchill');
		expect(paragraphText(sent?.letter?.date ?? [])).toBe('January 12, 2027');

		// The letter that is not sent does change, so the test above is not empty.
		const draft = await loadLetter(sql, 2026, robin, '2027-02-01');
		expect(draft?.sentAt).toBeNull();
		expect(draft?.letter?.signerName).toBe('Sam Newsigner');
	});

	it('keeps the total, name and address it was sent with', async () => {
		const casey = donor('Casey Sample', { street: '12 Fake Street' });
		pay({ donorId: casey, date: '2026-05-02', lines: [['420', 10_000]] });
		await markLettersSent(sql, 2026, '2027-01-12');

		sql.run("UPDATE donors SET display_name = 'Casey Renamed', address_line1 = NULL");
		pay({ donorId: casey, date: '2026-12-30', lines: [['420', 2500]] });

		const view = await loadLetters(sql, 2026);
		expect(view.letters).toEqual([
			{
				donorId: casey,
				name: 'Casey Sample',
				totalCents: 10_000,
				version: 1,
				hasAddress: true,
				sentAt: '2027-01-12'
			}
		]);
		const letter = await loadLetter(sql, 2026, casey, '2027-02-01');
		expect(letter?.summary.totalCents).toBe(10_000);
		expect(letter?.letter?.address?.map(paragraphText)[1]).toBe('12 Fake Street');
	});

	it('marks only the letters not sent yet, and never twice', async () => {
		const casey = donor('Casey Sample');
		pay({ donorId: casey, date: '2026-05-02', lines: [['420', 10_000]] });
		expect(await markLettersSent(sql, 2026, '2027-01-12')).toBe(1);
		expect(await markLettersSent(sql, 2026, '2027-01-13')).toBe(0);
		expect(await lettersToPrint(sql, 2026, '2027-01-13')).toEqual([]);

		const late = donor('Robin Placeholder');
		pay({ donorId: late, date: '2026-12-01', lines: [['420', 4000]] });
		const toPrint = await lettersToPrint(sql, 2026, '2027-01-20');
		expect(toPrint.map((entry) => entry.name)).toEqual(['Robin Placeholder']);
		expect(await markLettersSent(sql, 2026, '2027-01-20')).toBe(1);
		expect(sql.all('SELECT donor_id, status, method FROM letters ORDER BY id')).toEqual([
			{ donor_id: casey, status: 'sent', method: 'paper' },
			{ donor_id: late, status: 'sent', method: 'paper' }
		]);
	});

	it('waits while a payment of the year is still to categorize', async () => {
		const casey = donor('Casey Sample');
		pay({ donorId: casey, date: '2026-05-02', lines: [['420', 10_000]] });
		pay({ donorId: casey, date: '2026-06-02', lines: [['420', 500]], status: 'suggested' });
		await expect(markLettersSent(sql, 2026, '2027-01-12')).rejects.toThrow('To do');
		await expect(lettersToPrint(sql, 2026, '2027-01-12')).rejects.toThrow('To do');
		expect((await loadLetter(sql, 2026, casey, '2027-01-12'))?.blocked).toBe(true);
		expect(sql.all('SELECT id FROM letters')).toEqual([]);
	});

	it('makes the payments in a sent letter read-only, and leaves a later payment open', async () => {
		sql.run('INSERT INTO months (year, month) VALUES (2026, 5)');
		const month = lastId();
		const casey = donor('Casey Sample');
		const counted = pay({ donorId: casey, date: '2026-05-02', lines: [['420', 10_000]] });
		await markLettersSent(sql, 2026, '2027-01-12');
		const later = pay({
			donorId: casey,
			date: '2026-05-20',
			lines: [['420', 2000]],
			status: 'suggested'
		});
		sql.run('UPDATE payments SET month_id = ?', [month]);

		const payments = await listPayments(sql, 2026, 5);
		expect(payments.map((payment) => [payment.id, payment.inSentLetter])).toEqual([
			[counted, true],
			[later, false]
		]);
		const line = {
			accountCode: '420',
			classCode: null,
			amountCents: 10_000,
			source: 'user' as const
		};
		await expect(
			confirmPayments(sql, [{ paymentId: counted, lines: [line], linkPlanId: null }])
		).rejects.toThrow('This payment is in a letter that was sent.');
		await expect(markNotIncome(sql, counted)).rejects.toThrow('letter that was sent');
		await expect(markNotIncome(sql, later)).resolves.toBeUndefined();
	});
});
