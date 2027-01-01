import {
  fieldNamed,
  hash,
  isFields,
  isIssue,
  isOwnId,
  isPlace,
  namesOf,
  putOn,
  said,
  valueOf,
} from "./answers.rules.ts";
import type { Fields, Json } from "./answers.rules.ts";

/**
 * What a call wrote counts as its own only where the call itself proves it, and everything else is news:
 * the one thing that its answer names, and the values that it put on a thing. A run that starts once too
 * often does less harm than a message of which nobody hears.
 */
export interface Written {
  identity: string;
  /** Whether it made the thing. Otherwise it put one value on it. */
  isMade: boolean;
}
/** The ID of a thing that was made, or a thing, its field and the value that was put there. */
export type Proof = [id: string] | [thing: string, field: string, value: string];

/** An ID says something only within its server, or within the workspace for what Runhall has. */
export const identityOf = (server: string, proof: Proof) => hash(server, ...proof);

/** Such as 12, which at the same server can be an email as well as a contact. */
const isCommon = (id: string) => /^\d{1,6}$/u.test(id);
/** Such as the number of an issue, which its other calls take in place of its ID. */
const isNumber = (key: string) => /^(?:number|iid)$|_number$|[a-z]Number$/u.test(key);
const numbersOf = (fields: Fields) =>
  Object.entries(fields).flatMap(([key, value]) => (isNumber(key) ? said(value) : []));

/** Each text and number that a call was given, wherever it stands. */
const allIn = (value: Json): Array<string> =>
  Array.isArray(value) || isFields(value) ? Object.values(value).flatMap(allIn) : said(value);
const objectsIn = (value: Json): Array<Fields> =>
  Array.isArray(value) || isFields(value)
    ? [...(isFields(value) ? [value] : []), ...Object.values(value).flatMap(objectsIn)]
    : [];

/** The thing that an input is about, by its ID or else by its number. */
function aboutOf(input: Fields): string | undefined {
  const names = namesOf(input);
  const numbers = numbersOf(input);
  const some =
    names.every(({ key }) => isPlace(key)) && numbers.length > 0
      ? numbers
      : names.map(({ id }) => id);
  return some.length === 1 ? some[0] : undefined;
}

/**
 * The values of an input with the thing on which each was put. A text of several lines is none, because
 * whoever writes a page anew also writes what others had added there.
 */
function valuesPut(
  input: Json,
  known: { things: Array<string>; namedLike: (id: string) => Array<string> },
  key = "",
): Array<Proof> {
  if (Array.isArray(input)) {
    return input.flatMap((one) => valuesPut(one, known, key));
  }
  if (isFields(input)) {
    const about = aboutOf(input);
    const things = about ? known.namedLike(about) : known.things;
    return Object.entries(input).flatMap(([name, inner]) =>
      valuesPut(inner, { ...known, things }, name),
    );
  }
  return said(input)
    .filter((value) => !value.includes("\n"))
    .flatMap((value) => known.things.map((thing): Proof => [thing, fieldNamed(key), value]));
}

/** Such as the messages of a conversation, which others can have written too. */
const showsEntries = (value: Json): boolean =>
  isFields(value) &&
  Object.entries(value).some(([key, inner]) =>
    Array.isArray(inner) ? !putOn(key) && inner.some(isFields) : showsEntries(inner),
  );
/** The things with an ID in an answer, the outermost ones. An entry of a list is none. */
const thingsIn = (value: Json): Array<Fields> =>
  !isFields(value)
    ? []
    : namesOf(value).length > 0
      ? [value]
      : Object.values(value).flatMap((inner) => thingsIn(inner));

/** The thing that a call made: the only one in its answer, and the call was not given it. */
function madeIn(answer: Json, given: Set<string>): Array<string> {
  const [thing, ...others] = showsEntries(answer) ? [] : thingsIn(answer);
  if (!thing || others.length > 0) {
    return [];
  }
  const [name, ...more] = namesOf(thing);
  // A comment also says on which issue it is.
  const own = Object.entries(thing).flatMap(([key, value]) =>
    isOwnId(key) && !isIssue(key) ? said(value) : [],
  );
  const isGiven = [name?.id ?? "", ...own, ...numbersOf(thing)]
    .map((id) => id.toLowerCase())
    .some((id) => given.has(id));
  return name && more.length === 0 && !isPlace(name.key) && !isGiven ? [name.id] : [];
}

/** Many servers answer with a sentence, such as “Email sent with ID: 18c2f0a”. */
function madeInWords(text: string, given: Set<string>): Array<string> {
  const ids = [...text.matchAll(/(?:(\w+)\s+)?\bids?\b\W{0,6}(?:is\b\W{1,4})?([\w-]+)/giu)].flatMap(
    ([, before = "", id = ""]) => (/\d/u.test(id) && !isPlace(`${before}id`) ? [id] : []),
  );
  const addresses = [...text.matchAll(/https?:\/\/[^\s"'<>()]+/gu)].map(([address]) =>
    address.replace(/[.,;:!?]+$/u, ""),
  );
  const named = [...new Set(ids.length > 0 ? ids : addresses)];
  return named.length === 1 ? named.filter((id) => !given.has(id.toLowerCase())) : [];
}

/**
 * What a call wrote. `made` are the IDs that its answer does not name. It keeps only hashes, because the
 * call can have been in a private thread.
 */
export function writtenBy(
  server: string,
  {
    input,
    answer: said,
    made: alsoMade = [],
  }: { input: Json; answer: Json; made?: Array<string> | undefined },
): Array<Written> {
  const given = new Set(allIn(input).map((text) => text.toLowerCase()));
  const answer = typeof said === "string" ? valueOf(said) : said;
  const made = [
    ...alsoMade,
    ...(typeof answer === "string" ? madeInWords(answer, given) : madeIn(answer, given)),
  ];
  const shown = objectsIn(answer);
  // An answer can name what the call was given in another way, such as A-12 for 12.
  const namedLike = (id: string) => {
    const names = shown.flatMap((thing) => {
      const its = namesOf(thing).map((name) => name.id);
      const isSame = [...its, ...numbersOf(thing)].some(
        (other) => other.toLowerCase() === id.toLowerCase(),
      );
      return isSame && its.length === 1 ? its : [];
    });
    return [...new Set([id, ...names, ...made])];
  };
  const proofs: Array<Proof> = [
    ...made.map((id): Proof => [id]),
    ...valuesPut(input, { things: made, namedLike }),
  ];
  const all = new Map(
    proofs.flatMap((proof) =>
      isCommon(proof[0]) ? [] : [[identityOf(server, proof), proof.length === 1]],
    ),
  );
  // In one order, so that two calls about the same things wait for each other and not in a circle.
  return [...all]
    .map(([identity, isMade]) => ({ identity, isMade }))
    .toSorted((one, other) => (one.identity < other.identity ? -1 : 1));
}
