// Runs the Year-end letters reads against a real SQLite database with the real migrations.
// Expected values come from docs/examples.md sections E and F. All names are fake.

import { beforeEach, describe, expect, it } from 'vitest';
import { paragraphText } from '../domain/letter.ts';
import { listPayments } from './categorize-read.ts';
import { confirmPayments } from './categorize.ts';
import { prepareImport, saveImport } from './import.ts';
import { loadLetter, loadLetters, loadRecipients, markLettersSent, startYear } from './letters.ts';
import { savePlanPrice } from './reference.ts';
import { letterFixture } from './letters.test-helper.ts';
import { createTestSql, type TestSql } from './test-sql.ts';

type Fixture = ReturnType<typeof letterFixture>;

let sql: TestSql;
let donor: Fixture['donor'];
let planId: Fixture['planId'];
let pay: Fixture['pay'];
let link: Fixture['link'];

beforeEach(() => {
	sql = createTestSql();
	({ donor, planId, pay, link } = letterFixture(sql));
});

const PATRON_PRINT = 'Patron Subscription - Print';

describe('startYear', () => {
	it('is last year when it holds payments', () => {
		expect(startYear([2027, 2026], '2027-01-12')).toBe(2026);
	});

	it('is the latest year with payments when last year holds none', () => {
		expect(startYear([2026], '2026-12-11')).toBe(2026);
	});

	it('is last year when nothing is imported yet', () => {
		expect(startYear([], '2027-01-12')).toBe(2026);
	});
});

describe('loadLetters', () => {
	it('E8 and E1: lists who gets a letter, with the version', async () => {
		const casey = donor('Casey Sample');
		link('I-FAKESUB00001', PATRON_PRINT, casey);
		pay({ donorId: casey, date: '2026-03-03', lines: [['420', 25_000]] });
		pay({
			donorId: casey,
			date: '2026-11-14',
			lines: [
				['400', 4500],
				['420', 4500]
			],
			subscriptionId: 'I-FAKESUB00001'
		});
		const basic = donor('Basil Example');
		pay({ donorId: basic, date: '2026-02-01', lines: [['400', 4500]] });

		const view = await loadLetters(sql, 2026);
		expect(view.letters).toEqual([
			{
				donorId: casey,
				name: 'Casey Sample',
				totalCents: 29_500,
				version: 2,
				sentAt: null,
				hasAddress: false
			}
		]);
		expect(view.totalCents).toBe(29_500);
		expect(view.years).toEqual([2026]);
		expect(view.checklist.missingDescriptions).toEqual([]);
	});

	it('E13: a January refund takes from the December payment it belongs to', async () => {
		const pat = donor('Pat Example');
		const original = pay({ donorId: pat, date: '2026-12-20', lines: [['420', 10_000]] });
		pay({
			donorId: pat,
			date: '2027-01-05',
			lines: [['420', -10_000]],
			refundOf: original
		});
		pay({ donorId: pat, date: '2027-02-01', lines: [['420', 2000]] });

		expect((await loadLetters(sql, 2026)).letters).toEqual([]);
		expect((await loadLetters(sql, 2027)).letters.map((letter) => letter.totalCents)).toEqual([
			2000
		]);
	});

	it('E14: the tax year stored with the payment decides, not the date', async () => {
		// 23:30 Pacific on Dec 31 is already Jan 1 in UTC; the importer stores tax year 2026 (A2).
		const sam = donor('Sam Sample');
		pay({ donorId: sam, date: '2026-12-31', lines: [['420', 5000]], taxYear: 2026 });
		pay({ donorId: sam, date: '2027-01-01', lines: [['420', 3000]], taxYear: 2027 });
		// A check written in December 2026 that the editor set to 2027 (D29).
		pay({
			donorId: sam,
			date: '2026-12-30',
			lines: [['420', 700]],
			taxYear: 2027,
			source: 'check'
		});

		expect((await loadLetters(sql, 2026)).letters[0]?.totalCents).toBe(5000);
		expect((await loadLetters(sql, 2027)).letters[0]?.totalCents).toBe(3700);
	});

	it('E16: a meeting gets a letter for its contribution on 420.2', async () => {
		const meeting = donor('Fake Valley Friends Meeting');
		pay({ donorId: meeting, date: '2026-04-01', lines: [['420.2', 50_000]] });
		expect((await loadLetters(sql, 2026)).letters).toMatchObject([
			{ name: 'Fake Valley Friends Meeting', totalCents: 50_000, version: 1 }
		]);
	});

	it("E13: counts a January refund still to categorize in the December payment's year", async () => {
		const pat = donor('Pat Example');
		const original = pay({ donorId: pat, date: '2026-12-20', lines: [['420', 10_000]] });
		pay({
			donorId: pat,
			date: '2027-01-05',
			lines: [['420', -10_000]],
			refundOf: original,
			status: 'suggested'
		});
		expect((await loadLetters(sql, 2026)).checklist.toCategorize).toBe(1);
		expect((await loadLetters(sql, 2027)).checklist.toCategorize).toBe(0);
	});

	it('counts only confirmed payments, and counts the rest as still to categorize', async () => {
		const pat = donor('Pat Example');
		pay({ donorId: pat, date: '2026-05-01', lines: [['420', 2500]] });
		pay({ donorId: pat, date: '2026-06-01', lines: [['420', 1000]], status: 'suggested' });
		pay({ donorId: pat, date: '2026-07-01', lines: [], status: 'needs_decision' });
		pay({ donorId: pat, date: '2026-08-01', lines: [], status: 'excluded' });

		const view = await loadLetters(sql, 2026);
		expect(view.letters[0]?.totalCents).toBe(2500);
		expect(view.checklist.toCategorize).toBe(2);
	});

	it('D4: a Patron check split by hand has no plan, so the letter cannot say what was received', async () => {
		const pat = donor('Pat Example');
		const check = pay({
			donorId: pat,
			date: '2026-03-03',
			source: 'check',
			lines: [
				['400', 4500],
				['420', 4500]
			]
		});
		const view = await loadLetters(sql, 2026);
		expect(view.checklist.missingDescriptions).toEqual([
			{ id: check, donorId: pat, name: 'Pat Example', dateLocal: '2026-03-03', paidCents: 9000 }
		]);
	});

	it('takes the words from the suggested plan when the subscription is not linked', async () => {
		const pat = donor('Pat Example');
		pay({
			donorId: pat,
			date: '2026-03-03',
			lines: [
				['400', 4500],
				['420', 4500]
			],
			suggestedPlanId: planId(PATRON_PRINT)
		});
		expect((await loadLetters(sql, 2026)).checklist.missingDescriptions).toEqual([]);
	});

	it('lists possible matches not answered yet, and counts letters with no address', async () => {
		const first = donor('Pat Example', { street: '12 Fake Street' });
		const second = donor('Pat Example');
		sql.run('UPDATE donors SET possible_match_donor_id = ? WHERE id = ?', [first, second]);
		// Two namesakes the editor already called different people: not asked again.
		const robin = donor('Robin Sample');
		donor('Robin Sample');
		pay({ donorId: first, date: '2026-05-01', lines: [['420', 2500]] });
		pay({ donorId: robin, date: '2026-05-01', lines: [['420', 2500]] });

		const { checklist } = await loadLetters(sql, 2026);
		expect(checklist.possibleMatches).toEqual([{ donorId: second, name: 'Pat Example' }]);
		expect(checklist.noAddress).toBe(1);
	});

	it('counts a merged donor as the donor it was merged into', async () => {
		const kept = donor('Pat Example');
		const merged = donor('Pat Example', { mergedInto: kept });
		pay({ donorId: kept, date: '2026-05-01', lines: [['420', 2500]] });
		pay({ donorId: merged, date: '2026-06-01', lines: [['420', 1500]] });

		const view = await loadLetters(sql, 2026);
		expect(view.letters).toMatchObject([{ donorId: kept, totalCents: 4000 }]);
		expect(view.checklist.possibleMatches).toEqual([]);
	});

	it('keeps the amounts saved at categorizing when a price changes later', async () => {
		const casey = donor('Casey Sample');
		const id = pay({
			donorId: casey,
			date: '2026-11-14',
			lines: [],
			status: 'suggested',
			suggestedPlanId: planId(PATRON_PRINT)
		});
		sql.run('UPDATE payments SET gross_cents = 9000 WHERE id = ?', [id]);
		await confirmPayments(sql, [
			{
				paymentId: id,
				lines: [
					{ accountCode: '400', classCode: 'magazine', amountCents: 4500, source: 'plan' },
					{ accountCode: '420', classCode: 'magazine', amountCents: 4500, source: 'plan' }
				],
				linkPlanId: null
			}
		]);
		const before = await loadLetter(sql, 2026, casey, '2027-01-12');

		await savePlanPrice(sql, planId(PATRON_PRINT), '2026-01-01', { part: 'price', input: '120' });
		const after = await loadLetter(sql, 2026, casey, '2027-01-12');
		const price = sql.all<{ price_cents: number }>(
			'SELECT price_cents FROM plan_prices WHERE plan_id = ? ORDER BY id DESC LIMIT 1',
			[planId(PATRON_PRINT)]
		);
		expect(price[0]?.price_cents).toBe(12_000);

		expect(after?.summary.totalCents).toBe(4500);
		expect(after?.summary.subscriptionPayments).toMatchObject([
			{ paidCents: 9000, valueCents: 4500, contributionCents: 4500 }
		]);
		expect(after?.letter?.body.map(paragraphText)).toEqual(before?.letter?.body.map(paragraphText));
	});
});

describe('A14: a payment out never reaches a letter (D78)', () => {
	const HEADER =
		'Date,Time,Time Zone,Description,Currency,Gross,Fee,Net,Balance,Transaction ID,From Email Address,Name,Bank Name,Bank Account,Shipping and Handling Amount,Sales Tax,Invoice ID,Reference Txn ID';
	// The editor pays back a Fellow's travel. The Fellow also gave a contribution, with the
	// same email: the payment out must still not touch the Fellow's total or letter.
	const STATEMENT = [
		HEADER,
		'03/03/2026,10:00:00,America/Los_Angeles,Donation Payment,USD,100.00,-2.48,97.52,"1,000.00",FAKEOUT000000001,fellow@example.com,Fellow Sample,,,0.00,0.00,,',
		'04/10/2026,11:00:00,America/Los_Angeles,Express Checkout Payment,USD,-300.00,0.00,-300.00,700.00,FAKEOUT000000002,fellow@example.com,Fellow Sample,,,0.00,0.00,,'
	].join('\n');

	it('imports and confirms the payment out on an expense account, and the letter is unchanged', async () => {
		const prepared = await prepareImport(sql, STATEMENT);
		if (!prepared.ok) throw new Error('The statement was not read.');
		await saveImport(sql, 'statement.csv', prepared.plan);
		const [march] = await listPayments(sql, 2026, 3);
		const [april] = await listPayments(sql, 2026, 4);
		if (!march || !april) throw new Error('A payment is missing.');
		expect(april).toMatchObject({ paymentOut: true, donor: null, grossCents: -30_000 });

		await confirmPayments(sql, [
			{
				paymentId: march.id,
				lines: [{ accountCode: '420', classCode: null, amountCents: 10_000, source: 'user' }],
				linkPlanId: null
			},
			{
				paymentId: april.id,
				lines: [{ accountCode: '610.2', classCode: null, amountCents: -30_000, source: 'user' }],
				linkPlanId: null
			}
		]);

		const donors = sql.all<{ id: number }>('SELECT id FROM donors');
		expect(donors).toHaveLength(1);
		const view = await loadLetters(sql, 2026);
		expect(view.letters).toMatchObject([{ name: 'Fellow Sample', totalCents: 10_000 }]);
		expect(view.totalCents).toBe(10_000);
		const letter = (await loadLetter(sql, 2026, donors[0]?.id ?? 0, '2027-01-12'))?.letter;
		if (!letter) throw new Error('The Fellow gets a letter.');
		const text = letter.body.map(paragraphText).join(' ');
		expect(text).toContain('$100.00');
		expect(text).not.toContain('300');
	});
});

describe('loadLetter', () => {
	it('F2: builds the version 2 letter from the settings and the payments', async () => {
		const casey = donor('Casey Sample', { greeting: 'Casey', street: '12 Fake Street' });
		link('I-FAKESUB00001', PATRON_PRINT, casey);
		pay({ donorId: casey, date: '2026-03-03', lines: [['420', 25_000]] });
		pay({
			donorId: casey,
			date: '2026-11-14',
			lines: [
				['400', 4500],
				['420', 4500]
			],
			subscriptionId: 'I-FAKESUB00001'
		});
		const view = await loadLetter(sql, 2026, casey, '2027-01-12');
		const letter = view?.letter;
		if (!letter) throw new Error('Casey gets a letter.');
		expect(letter.heading).toBe('Western Friend');
		expect(paragraphText(letter.date)).toBe('January 12, 2027');
		expect(letter.address?.map(paragraphText)).toEqual([
			'Casey Sample',
			'12 Fake Street',
			'Faketown, CA 90000'
		]);
		expect(paragraphText(letter.greeting)).toBe('Dear Casey,');
		expect(letter.body.map(paragraphText).slice(0, 3)).toEqual([
			'Thank you for your generous contributions to Western Friend in 2026 in the amount of $295.00.',
			'This total includes $45.00 from your subscription payment of $90.00 on November 14, 2026. In exchange for that payment you received a one-year Patron print subscription to Western Friend, with an estimated value of $45.00. You received no goods or services in exchange for your other contributions.',
			'Western Friend is published under the 501(c)3 nonprofit status of Friends Bulletin Corporation, EIN 93-1156843.'
		]);
		expect(letter.signerName).toBe('Caitlin Churchill');
		expect(letter.signerTitle).toBe('Editor / Executive Director');
		expect(letter.signOff).toBe('In gratitude,');
	});

	it('F1: version 1 for a monthly donor, and the letters before and after', async () => {
		const ada = donor('Ada Example');
		const bo = donor('Bo Sample');
		const cy = donor('Cy Example');
		for (const id of [ada, bo, cy]) {
			for (let month = 1; month <= 12; month++) {
				pay({
					donorId: id,
					date: `2026-${String(month).padStart(2, '0')}-08`,
					lines: [['420', 1500]]
				});
			}
		}
		const view = await loadLetter(sql, 2026, bo, '2027-01-12');
		expect(paragraphText(view?.letter?.body[0] ?? [])).toBe(
			'Thank you for your generous contribution to Western Friend in 2026 in the amount of $180.00. You received no goods or services in exchange for this contribution.'
		);
		expect(view?.previousDonorId).toBe(ada);
		expect(view?.nextDonorId).toBe(cy);
	});

	it('has no letter for a donor whose contribution was refunded', async () => {
		const pat = donor('Pat Example');
		const original = pay({ donorId: pat, date: '2026-03-10', lines: [['420', 10_000]] });
		pay({ donorId: pat, date: '2026-05-02', lines: [['420', -10_000]], refundOf: original });
		const view = await loadLetter(sql, 2026, pat, '2027-01-12');
		expect(view?.letter).toBeNull();
		expect(view?.summary.totalCents).toBe(0);
	});

	it('returns null for a donor that does not exist', async () => {
		expect(await loadLetter(sql, 2026, 999, '2027-01-12')).toBeNull();
	});
});

describe('loadRecipients', () => {
	it('lists every donor who gets a letter, with all emails, sent or not', async () => {
		const casey = donor('Casey Sample');
		const merged = donor('Casey S.', { mergedInto: casey });
		const robin = donor('Robin Placeholder');
		sql.run('INSERT INTO donor_emails (donor_id, email) VALUES (?, ?), (?, ?)', [
			casey,
			'casey@example.com',
			merged,
			'casey.s@example.org'
		]);
		pay({ donorId: casey, date: '2026-05-02', lines: [['420', 125_000]] });
		await markLettersSent(sql, 2026, '2027-01-12');
		pay({ donorId: robin, date: '2026-06-02', lines: [['420', 4500]], source: 'check' });

		expect(await loadRecipients(sql, 2026)).toEqual([
			{
				name: 'Casey Sample',
				emails: ['casey@example.com', 'casey.s@example.org'],
				totalCents: 125_000,
				version: 1
			},
			{ name: 'Robin Placeholder', emails: [], totalCents: 4500, version: 1 }
		]);
	});
});
