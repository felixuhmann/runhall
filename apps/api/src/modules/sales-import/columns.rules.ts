import { fieldTarget, importProperties } from "@company/shared";
import type { SalesField, SalesKind } from "@company/shared";

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** How other tools name what a column holds, in English and German, as `plain` writes it. */
const COMMON = {
  owner: "besitzer|zustandig|verantwortlich|inhaber|betreuer|assigned to|account owner",
  label: "label|tag|tags|etiketten",
};
const FIRM =
  "company|company name|firma|firmenname|unternehmen|organization|organisation|account|account name|associated company|kunde|organization name|customer";
const FIRM_SITE =
  "website|website url|company domain name|company domain|domain|web|homepage|url|webseite|internetseite|organization website";
const SYNONYMS: Record<SalesKind, Record<string, string>> = {
  company: {
    ...COMMON,
    name: FIRM,
    website: FIRM_SITE,
    about: "description|beschreibung|info|short description|notes|notiz",
    relationship: "lifecycle stage|type|status|beziehung|typ",
  },
  contact: {
    owner: COMMON.owner,
    name: "full name|contact|contact name|kontakt|ansprechpartner|vollstandiger name|display name|person",
    firstName: "vorname|given name",
    lastName: "nachname|surname|family name|familienname",
    email:
      "e mail|mail|email address|e mail address|e mail adresse|email 1|e mail 1 value|email work|email home|email other|mailadresse|additional email addresses|work email",
    role: "position|job title|title|jobtitel|funktion|rolle|titel",
    company: FIRM,
    companyWebsite: FIRM_SITE,
    phone:
      "phone number|telefon|telefonnummer|mobile|mobile phone number|mobile phone|handy|mobil|phone work|phone mobile|phone 1 value|tel",
    link: "linkedin|linkedin url|linkedin profile|profile|profil",
    doNotContact:
      "unsubscribed|unsubscribed from all email|opted out|kein kontakt|nicht kontaktieren",
  },
  deal: {
    ...COMMON,
    name: "deal name|title|titel|opportunity|opportunity name|auftrag",
    company: `${FIRM}|associated company primary`,
    companyWebsite: FIRM_SITE,
    stage: "deal stage|phase|status|verkaufsphase|pipeline stage",
    once: "value|amount|betrag|wert|summe|deal value|volumen",
    monthly: "monthly value|mrr|monatlich|monthly recurring revenue",
    closesOn:
      "close date|closing date|expected close date|abschlussdatum|erwartetes abschlussdatum|closes on",
    contact:
      "contact|contact person|associated contact|kontakt|ansprechpartner|contact name|person",
    sentBy: "referred by|empfohlen von",
    source: "lead source|original source|quelle|herkunft|deal source|source channel",
    description: "deal description|beschreibung|notes|notizen|notiz",
  },
};
/** Pipedrive puts these before the names of its columns, HubSpot before some. */
const PREFIXES: Record<SalesKind, RegExp> = {
  company: /^(?:organization|organisation|company|firmen?) (?!domain)/u,
  contact: /^(?:person|contact|kontakt) (?!person)/u,
  deal: /^(?:deal) /u,
};

const wordsFor = (kind: SalesKind) =>
  new Map([
    ...Object.entries(SYNONYMS[kind]).flatMap(([property, words]) =>
      words.split("|").map((word) => [word, property] as const),
    ),
    ...Object.entries(importProperties[kind]).map(
      ([property, name]) => [plain(name), property] as const,
    ),
  ]);
/** What more than one column can go to without asking. */
const SEVERAL = new Set(["email", "label", "phone"]);

/** Where each column goes, by its name. Null for one that nobody can tell. */
export function guessTargets(
  kind: SalesKind,
  header: Array<string>,
  fields: Array<SalesField>,
): Array<string | null> {
  const words = wordsFor(kind);
  const own = new Map(
    fields.flatMap(({ id, name, kind: of }) =>
      of === kind ? [[plain(name), fieldTarget(id)] as const] : [],
    ),
  );
  const names = new Set(Object.values<string>(importProperties[kind]).map(plain));
  const guesses = header.map((name) => {
    const word = plain(name);
    const bare = word.replace(PREFIXES[kind], "");
    return names.has(word)
      ? words.get(word)
      : (own.get(word) ?? words.get(word) ?? words.get(bare));
  });
  return guesses.map((target, index) =>
    target === undefined || (!SEVERAL.has(target) && guesses.indexOf(target) < index)
      ? null
      : target,
  );
}
