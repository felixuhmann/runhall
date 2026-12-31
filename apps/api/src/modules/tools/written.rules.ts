import {
  hash,
  isAboutAnswer,
  isAddress,
  isFields,
  isOtherId,
  isOwnId,
  momentOf,
  valueOf,
} from "./answers.rules.ts";
import type { Json } from "./answers.rules.ts";

/** `isMade` is whether a call made what has this ID, and did not only change or name it. */
export interface Written {
  identity: string;
  isMade: boolean;
}

/** An ID says something only within its server, or within the workspace for what Runhall has. */
export const identityOf = (server: string, id: string) => hash(server, id);

/** Such as the number of an issue, which its other calls take in place of its ID. */
const isNumber = (key: string) => /^(?:number|iid)$|_number$|[a-z]Number$/u.test(key);
/** Where something is, and not what it is. */
const isPlace = (key: string) =>
  /^(?:thread|conversation|chat|channel|parent|calendar|folder|project|user|account|team|workspace)_?id$/iu.test(
    key,
  );
/** No name of a field says that an input such as `to` or `issue` takes an ID, but its value does. */
const looksLikeId = (text: string) =>
  /^\S{4,}$/u.test(text) && /\d/u.test(text) && momentOf(text) === null;

const said = (value: Json) =>
  typeof value === "string" || typeof value === "number" ? [String(value).trim()] : [];

/** Every ID that a call was given. */
function given(input: Json, key = ""): Array<string> {
  if (Array.isArray(input)) {
    return input.flatMap((one) => given(one, key));
  }
  if (isFields(input)) {
    return Object.entries(input).flatMap(([name, inner]) => given(inner, name));
  }
  const isNamed = [isOwnId, isOtherId, isNumber, isAddress, isPlace].some((is) => is(key));
  return said(input).filter((id) => id && (isNamed || /_?ids$/iu.test(key) || looksLikeId(id)));
}
/** The path of a file that a call writes. The server gives it no other ID. */
function paths(input: Json, key = ""): Array<string> {
  if (Array.isArray(input)) {
    return input.flatMap((one) => paths(one, key));
  }
  return isFields(input)
    ? Object.entries(input).flatMap(([name, inner]) => paths(inner, name))
    : /^(?:path|uri)$/iu.test(key)
      ? said(input)
      : [];
}

type Found = Array<{ id: string; isMade: boolean }>;

/**
 * The IDs of an answer. What the call was given it only changed, with everything that the server says
 * about it. Entries of a list speak for themselves, such as the messages of a thread.
 */
function answered(value: Json, known: Set<string>, isGiven = false): Found {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => answered(entry, known));
  }
  if (!isFields(value)) {
    return [];
  }
  const named = Object.entries(value).flatMap(([key, inner]) =>
    isAboutAnswer(key) ? [] : said(inner).map((id) => ({ key, id })),
  );
  const of = (...kinds: Array<(key: string) => boolean>) =>
    named.filter(({ key }) => kinds.some((is) => is(key)));
  const candidates = [
    of(isOwnId, isNumber),
    of(isOtherId).filter(({ key }) => !isPlace(key)),
    of(isOtherId),
    of(isAddress),
  ];
  const own = candidates.find((some) => some.length > 0) ?? [];
  const isKnown = isGiven || own.some(({ id }) => known.has(id));
  return [
    ...of(isOwnId, isNumber, isOtherId, isAddress).map(({ id }) => ({
      id,
      isMade: !isKnown && !known.has(id),
    })),
    ...Object.values(value).flatMap((inner) =>
      answered(inner, known, isKnown && !Array.isArray(inner)),
    ),
  ];
}

/** Many servers answer with a sentence, such as “Email sent with ID: 18c2f0a”. */
function inWords(text: string, known: Set<string>): Found {
  const ids = [...text.matchAll(/\bids?\b\W{0,6}(?:is\b\W{1,4})?([\w-]{4,})/giu)]
    .flatMap(([, id = ""]) => id)
    .filter((id) => /\d/u.test(id));
  const addresses = [...text.matchAll(/https?:\/\/[^\s"'<>()]+/gu)].map(([address]) =>
    address.replace(/[.,;:!?]+$/u, ""),
  );
  return [...ids, ...addresses].map((id) => ({ id, isMade: !known.has(id) }));
}

/**
 * What a call wrote, by the IDs of its input and its answer. `made` are those that its answer does not
 * name. It keeps only hashes, because the call can have been in a private thread.
 */
export function writtenBy(
  server: string,
  { input, answer, made = [] }: { input: Json; answer: Json; made?: Array<string> | undefined },
): Array<Written> {
  const touched = given(input);
  const known = new Set(touched);
  const value = typeof answer === "string" ? valueOf(answer) : answer;
  const found = [
    ...touched.map((id) => ({ id, isMade: false })),
    ...[...paths(input), ...made].map((id) => ({ id, isMade: true })),
    ...(typeof value === "string" ? inWords(value, known) : answered(value, known)),
  ];
  const all = new Map<string, boolean>();
  for (const { id, isMade } of found) {
    const identity = identityOf(server, id);
    all.set(identity, isMade || all.get(identity) === true);
  }
  // In one order, so that two calls about the same things wait for each other and not in a circle.
  return [...all]
    .map(([identity, isMade]) => ({ identity, isMade }))
    .toSorted((one, other) => (one.identity < other.identity ? -1 : 1));
}
