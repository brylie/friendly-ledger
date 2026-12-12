// The people and organizations in a fake PayPal statement, and the amounts they pay. The list
// depends only on the seed (generate.ts). Every name is invented by Faker.

import { Faker, base, en, en_US } from '@faker-js/faker';

/** Yearly subscription prices in cents, from docs/SPEC.md section 3.3 (2026), with how common each is. */
const SUBSCRIPTION_PRICES = [
	{ weight: 20, value: 4500 }, // Basic Print
	{ weight: 10, value: 3900 }, // Basic PDF, Patron-free PDF prices
	{ weight: 6, value: 5700 }, // Basic Both
	{ weight: 12, value: 9000 }, // Patron Print
	{ weight: 5, value: 7800 }, // Patron PDF
	{ weight: 4, value: 11_400 }, // Patron Both
	{ weight: 5, value: 2000 }, // Low-income Print or PDF
	{ weight: 2, value: 3000 }, // Low-income Both
	{ weight: 3, value: 6500 }, // International Print
	{ weight: 2, value: 8500 } // International Both
];

const MONTHLY_DONATIONS = [
	{ weight: 3, value: 1000 },
	{ weight: 5, value: 1500 },
	{ weight: 3, value: 2000 },
	{ weight: 4, value: 2500 },
	{ weight: 2, value: 5000 },
	{ weight: 1, value: 10_000 }
];

export const ONE_TIME_DONATIONS = [
	{ weight: 6, value: 2000 },
	{ weight: 10, value: 2500 },
	{ weight: 4, value: 3500 },
	{ weight: 8, value: 5000 },
	{ weight: 3, value: 7500 },
	{ weight: 8, value: 10_000 },
	{ weight: 2, value: 15_000 },
	{ weight: 3, value: 25_000 },
	{ weight: 1, value: 50_000 },
	{ weight: 1, value: 125_000 }
];

export const ORGANIZATION_DONATIONS = [
	{ weight: 3, value: 10_000 },
	{ weight: 3, value: 25_000 },
	{ weight: 2, value: 50_000 },
	{ weight: 1, value: 100_000 }
];

const PLACE_WORDS = ['Creek', 'Meadow', 'Ridge', 'Valley', 'Grove', 'Harbor', 'Hill', 'Spring'];
const EMAIL_DOMAINS = ['example.com', 'example.org', 'example.net'];

type PayerKind = 'subscriber' | 'monthly' | 'oneTime' | 'organization';

export interface Payer {
	kind: PayerKind;
	name: string;
	email: string;
	/** Subscribers and monthly donors only. */
	subscriptionId: string | null;
	/** Cents. Subscribers and monthly donors pay this each time. */
	amount: number;
	/** 1 to 12: the month a yearly subscription renews. */
	renewalMonth: number;
	/** Day of the month the subscription or monthly donation is charged. */
	day: number;
}

export function makeFaker(seed: number): Faker {
	const faker = new Faker({ locale: [en_US, en, base] });
	faker.seed(seed);
	return faker;
}

export function pad(value: number, length: number): string {
	return String(value).padStart(length, '0');
}

/** "Naomi Ernser-Hayes" becomes "naomi.ernser.hayes". */
function slug(text: string): string {
	return text
		.normalize('NFKD')
		.toLowerCase()
		.split(/[^a-z]+/)
		.filter(Boolean)
		.join('.');
}

export function capitalize(word: string): string {
	return word.charAt(0).toUpperCase() + word.slice(1);
}

/** Two payers with the same name would share an email: add a number to the second. */
function uniqueEmail(email: string, used: Set<string>): string {
	const [local, domain] = email.split('@');
	let candidate = email;
	let suffix = 1;
	while (used.has(candidate)) {
		suffix += 1;
		candidate = `${local}${suffix}@${domain}`;
	}
	used.add(candidate);
	return candidate;
}

function payerIdentity(faker: Faker, kind: PayerKind): { name: string; email: string } {
	if (kind === 'organization') {
		const adjective = capitalize(faker.word.adjective());
		const place = faker.helpers.arrayElement(PLACE_WORDS);
		const host = slug(`${adjective} ${place}`).replaceAll('.', '');
		return { name: `${adjective} ${place} Friends Meeting`, email: `clerk@${host}.example.org` };
	}
	const name = `${faker.person.firstName()} ${faker.person.lastName()}`;
	const domain = faker.helpers.arrayElement(EMAIL_DOMAINS);
	return { name, email: `${slug(name)}@${domain}` };
}

function recurringAmount(faker: Faker, kind: PayerKind): number {
	if (kind === 'subscriber') return faker.helpers.weightedArrayElement(SUBSCRIPTION_PRICES);
	if (kind === 'monthly') return faker.helpers.weightedArrayElement(MONTHLY_DONATIONS);
	return 0;
}

/** The payer list depends only on the seed, so every month of the same seed shares it. */
export function makePayers(seed: number, count: number): Payer[] {
	const faker = makeFaker(seed);
	const payers: Payer[] = [];
	const usedEmails = new Set<string>();
	let nextSubscription = 1;

	for (let index = 0; index < count; index += 1) {
		const kind = faker.helpers.weightedArrayElement<PayerKind>([
			{ weight: 45, value: 'subscriber' },
			{ weight: 15, value: 'monthly' },
			{ weight: 34, value: 'oneTime' },
			{ weight: 6, value: 'organization' }
		]);
		const { name, email } = payerIdentity(faker, kind);
		const recurring = kind === 'subscriber' || kind === 'monthly';
		payers.push({
			kind,
			name,
			email: uniqueEmail(email, usedEmails),
			subscriptionId: recurring ? `I-FAKESUB${pad(nextSubscription++, 5)}` : null,
			amount: recurringAmount(faker, kind),
			renewalMonth: faker.number.int({ min: 1, max: 12 }),
			day: faker.number.int({ min: 1, max: 28 })
		});
	}
	return payers;
}
