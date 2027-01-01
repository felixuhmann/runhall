import { companiesOf, companyOf, fillCompanies } from "./companies.rules.ts";
import type { CompanyBook } from "./companies.rules.ts";
import type { Draft, Outcomes } from "./rows.rules.ts";
import { fill, newSubject, placeKey } from "./subjects.rules.ts";
import type { Subject } from "./subjects.rules.ts";

export const byAddress = (contacts: Array<Subject>) =>
  new Map(
    contacts.flatMap((contact) =>
      [...contact.emails].map((address) => [address, contact] as const),
    ),
  );

/** Finds or makes the contact of each row with an address, and gives it those of the row. */
function matchByAddress(drafts: Array<Draft>, contacts: Array<Subject>, newId: () => string) {
  const outcomes: Outcomes = new Map();
  /** The first row that names the company of each. Later ones do not move them. */
  const toPlace = new Map<Subject, Draft>();
  const addresses = byAddress(contacts);
  for (const draft of drafts) {
    const { name, adds } = draft;
    const [first = ""] = adds.emails;
    const found = [...adds.emails].map((address) => addresses.get(address)).find(Boolean);
    if (found?.isTrashed) {
      outcomes.set(draft, "in_trash");
      continue;
    }
    const contact = found ?? newSubject("contact", newId(), name ?? first);
    if (contact.isNew && contact.emails.has(contact.name) && name !== null) {
      contact.name = name;
    }
    outcomes.set(draft, contact);
    fill(contact, { emails: adds.emails }, (address) => !addresses.has(address));
    for (const address of contact.adds.emails) {
      addresses.set(address, contact);
    }
    const before = toPlace.get(contact);
    const isBetter = !before || (companyOf(draft).isNamed && !companyOf(before).isNamed);
    if (contact.companyId === null && isBetter) {
      toPlace.set(contact, draft);
    }
  }
  return { outcomes, toPlace };
}

function placeAt(contact: Subject, company: Subject) {
  contact.companyId = company.id;
  fill(contact, { values: { companyId: company.id } });
}

/** Gives each contact its company. A new one whose company is in Trash is not made. */
function placeAll(
  { outcomes, toPlace }: ReturnType<typeof matchByAddress>,
  companies: ReturnType<typeof companiesOf>,
) {
  for (const [contact, draft] of toPlace) {
    const company = companies.get(draft);
    if (company && !company.isTrashed) {
      placeAt(contact, company);
    } else if (company && contact.isNew) {
      toPlace.delete(contact);
      for (const [it, outcome] of outcomes) {
        if (outcome === contact) {
          outcomes.set(it, "company_in_trash");
        }
      }
    }
  }
}

/** The first contact of each name at each company, without those in Trash. */
function byNameAndPlace(contacts: Array<Subject>) {
  const named = new Map<string, Subject>();
  for (const contact of contacts) {
    const key = placeKey(contact.name, contact.companyId);
    if (!contact.isTrashed && !named.has(key)) {
      named.set(key, contact);
    }
  }
  return named;
}

/** Which contact each row is, or why it is none. One is known by an address, or by name at its company. */
export function matchContacts(
  usable: Array<Draft>,
  contacts: Array<Subject>,
  book: CompanyBook,
  newId: () => string,
): Outcomes {
  const { addressed = [], alone = [] } = Object.groupBy(usable, ({ adds }) =>
    adds.emails.size > 0 ? "addressed" : "alone",
  );
  const matched = matchByAddress(addressed, contacts, newId);
  const { outcomes, toPlace } = matched;
  const companies = companiesOf([...toPlace.values(), ...alone], book);
  placeAll(matched, companies);
  const named = byNameAndPlace([...contacts, ...toPlace.keys()]);
  for (const draft of alone) {
    const company = companies.get(draft);
    if (company?.isTrashed) {
      outcomes.set(draft, "company_in_trash");
      continue;
    }
    const name = draft.name ?? "";
    const key = placeKey(name, company?.id ?? null);
    const contact = named.get(key) ?? newSubject("contact", newId(), name);
    if (contact.isNew && company) {
      placeAt(contact, company);
    }
    named.set(key, contact);
    outcomes.set(draft, contact);
  }
  fillCompanies(companies, outcomes, book);
  return outcomes;
}
