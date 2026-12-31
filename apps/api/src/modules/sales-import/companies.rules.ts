import { domainOfEmails, domainOfWebsite, nameOfDomain } from "@company/shared";
import type { ImportPreview } from "@company/shared";
import { isDomain } from "./cells.rules.ts";
import type { Draft, Outcomes } from "./rows.rules.ts";
import { fill, keyOf, newSubject, subjectOf } from "./subjects.rules.ts";
import type { KnownRow, Subject } from "./subjects.rules.ts";

const claim = <Key>(map: Map<Key, Subject>, key: Key, subject: Subject) => {
  if (!map.has(key)) {
    map.set(key, subject);
  }
};

/**
 * The companies of the workspace and of the file. One is known by its domain, or else by its name.
 * Those in Trash are known by their domain only.
 */
export function companyBook(rows: Array<KnownRow>, newId: () => string) {
  const domains = new Map<string, Subject>();
  const names = new Map<string, Subject>();
  const all: Array<Subject> = [];
  /** How the file writes the name of each. */
  const written = new Map<Subject, Map<string, string>>();
  for (const row of rows) {
    const subject = subjectOf("company", row);
    all.push(subject);
    for (const domain of row.domains) {
      claim(domains, domain, subject);
    }
    if (!row.isTrashed) {
      claim(names, keyOf(row.name), subject);
    }
  }
  return {
    all,
    /** With `isOther`, one of the same name with another domain is another company. */
    lookUp: (domain: string | null, name: string | null, isOther = false): Subject | undefined => {
      const same = name === null ? undefined : names.get(keyOf(name));
      return (
        (domain === null ? undefined : domains.get(domain)) ??
        (isOther && domain !== null && same?.has.has("domain") ? undefined : same)
      );
    },
    create: (name: string): Subject => {
      const subject = newSubject("company", newId(), name);
      all.push(subject);
      return subject;
    },
    /** From now on this name and this domain are those of the company. */
    know: (subject: Subject, domain: string | null, name: string | null) => {
      if (domain !== null) {
        claim(domains, domain, subject);
      }
      if (name !== null) {
        claim(names, keyOf(name), subject);
        const said = written.get(subject) ?? new Map<string, string>();
        said.set(keyOf(name), said.get(keyOf(name)) ?? name);
        written.set(subject, said);
      }
    },
    /** Gives it this domain, unless that is another company's. */
    fillDomain: (subject: Subject, domain: string | null) => {
      if (domain !== null && domains.get(domain) === subject) {
        fill(subject, { values: { domain } });
      }
    },
    together: (): ImportPreview["together"] => {
      const domainOf = new Map([...domains].map(([domain, holder]) => [holder, domain]));
      return [...written].flatMap(([subject, said]) => {
        const others = [...said.values()].filter((name) => keyOf(name) !== keyOf(subject.name));
        return others.length === 0
          ? []
          : { names: [subject.name, ...others], domain: domainOf.get(subject) ?? null };
      });
    },
  };
}
export type CompanyBook = ReturnType<typeof companyBook>;

const firstThose = (drafts: Array<Draft>, comeFirst: (draft: Draft) => boolean) => [
  ...drafts.filter(comeFirst),
  ...drafts.filter((draft) => !comeFirst(draft)),
];

/** The domain of a row that is a company. */
function domainOf({ name, adds: { values } }: Draft): string | null {
  if (values.website !== undefined) {
    return domainOfWebsite(values.website);
  }
  return name !== null && isDomain(name) ? domainOfWebsite(`https://${name}`) : null;
}

/** Which company each row is, or why it is none. */
export function matchCompanies(usable: Array<Draft>, book: CompanyBook): Outcomes {
  const outcomes: Outcomes = new Map();
  for (const draft of firstThose(usable, (it) => domainOf(it) !== null)) {
    const domain = domainOf(draft);
    const website = draft.adds.values.website ?? "";
    const company =
      book.lookUp(domain, draft.name, true) ??
      book.create(draft.name ?? (domain === null ? website : nameOfDomain(domain)));
    if (company.isTrashed) {
      outcomes.set(draft, "in_trash");
      continue;
    }
    book.know(company, domain, draft.name);
    book.fillDomain(company, domain);
    outcomes.set(draft, company);
  }
  return outcomes;
}

/** What a row says about the company of its contact or deal. */
export const companyOf = ({ company, companyWebsite, adds }: Draft) => ({
  name: company !== null && !isDomain(company) ? company : null,
  /** Also a name that is a domain. */
  written: company,
  domain:
    (companyWebsite && domainOfWebsite(companyWebsite)) ||
    (company !== null && isDomain(company) && domainOfWebsite(`https://${company}`)) ||
    domainOfEmails([...adds.emails]),
  website: companyWebsite,
  isNamed: company !== null || companyWebsite !== null,
});

const isFull = (draft: Draft) => {
  const { domain, isNamed } = companyOf(draft);
  return domain !== null && isNamed;
};

/**
 * The company that each row names, made when it is not there. First those with a name and a domain,
 * so that every other row finds a company by either.
 */
export function companiesOf(drafts: Array<Draft>, book: CompanyBook): Map<Draft, Subject> {
  const companies = new Map<Draft, Subject>();
  for (const draft of firstThose(drafts, isFull)) {
    const { name, written, domain, website, isNamed } = companyOf(draft);
    const known = book.lookUp(domain, written);
    if (!known && !isNamed) {
      continue;
    }
    const company =
      known ??
      book.create(name ?? written ?? (domain === null ? (website ?? "") : nameOfDomain(domain)));
    if (known?.isNew && name !== null && isDomain(known.name)) {
      known.name = name;
    }
    if (!company.isTrashed) {
      book.know(company, domain, written);
    }
    companies.set(draft, company);
  }
  return companies;
}

/** Gives each company the domain and the website of its rows, but nothing of one that is left out. */
export function fillCompanies(
  companies: Map<Draft, Subject>,
  outcomes: Outcomes,
  book: CompanyBook,
) {
  for (const [draft, company] of companies) {
    if (company.isTrashed || typeof outcomes.get(draft) === "string") {
      continue;
    }
    const { domain, website } = companyOf(draft);
    book.fillDomain(company, domain);
    fill(company, { values: website === null ? {} : { website } });
  }
}
