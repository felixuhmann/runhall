import { z } from "zod";
import { hash, isFields, isItsId, isPlaceId, said, valueOf, valuesOf } from "./answers.rules.ts";
import type { Fields, Json } from "./answers.rules.ts";

/** An ID says something only within its server, or within the workspace for what Runhall has. */
export const identityOf = (server: string, id: string) => hash(server, id);

/** The texts and numbers in a value, those of the fields that count. */
function saidIn(
  value: Json,
  counts: (key: string, around: string) => boolean,
  key = "",
  around = "",
): Array<string> {
  if (Array.isArray(value)) {
    return value.flatMap((one) => saidIn(one, counts, isFields(one) ? "" : key, around));
  }
  if (isFields(value)) {
    return Object.entries(value).flatMap(([name, inner]) => saidIn(inner, counts, name, key));
  }
  return counts(key, around) ? said(value) : [];
}

const hasOwnId = (value: Fields) =>
  Object.entries(value).some(([key, inner]) => isItsId(key, "") && said(inner).length > 0);
/**
 * The IDs of an entry and of everything in it, without those of what it stands in. None when the entry or
 * one inside it has no ID of its own, because then nobody can say whose work all of it is.
 */
export function namesOf(entry: Json): Array<string> {
  const areNamed = (value: Json): boolean =>
    Array.isArray(value)
      ? value.every((one) => (!isFields(one) || hasOwnId(one)) && areNamed(one))
      : !isFields(value) || Object.values(value).every(areNamed);
  return areNamed([entry]) ? saidIn(entry, isItsId) : [];
}

/** Such as the messages of a conversation, which others can have written too. */
const showsEntries = (value: Json): boolean =>
  Array.isArray(value)
    ? value.some(isFields)
    : isFields(value) && Object.values(value).some(showsEntries);
/** Such as the number of an issue, which its other calls take in place of its ID. */
const isNumber = (key: string) => /^(?:number|iid)$|_number$|[a-z]Number$/u.test(key);
/** Many servers answer with a sentence, such as “Email sent with ID: 18c2f0a”. */
const WITH_ID = /(?:(\w+)\s+)?\bids?\b\W{0,6}(?:is\b\W{1,4})?([\w-]+)/giu;
const inWords = (text: string) =>
  [...text.matchAll(WITH_ID)].flatMap(([, before = "", id = ""]) =>
    /\d/u.test(id) ? [{ key: before ? `${before}_id` : "id", id }] : [],
  );
/** Such as 12, which at the same server can be an email as well as a contact. */
const isCommon = (id: string) => /^\d{1,6}$/u.test(id);

/**
 * The one thing that a call made, if its answer names one. It is none whose ID stands anywhere in what the
 * call was given, such as in an address, and none that has others in it. Everything else is news at the next look. A run that starts once too often does
 * less harm than a message of which nobody hears.
 */
function madeIn(input: Json, answer: Json): Array<string> {
  if (showsEntries(answer)) {
    return [];
  }
  const words = typeof answer === "string" && !/^\s*[[{]/u.test(answer) ? inWords(answer) : [];
  const idsWhere = (counts: typeof isItsId) => [
    ...saidIn(answer, counts),
    ...words.flatMap(({ key, id }) => (counts(key, "") ? [id] : [])),
  ];
  const [id, ...others] = new Set(idsWhere(isItsId));
  const given = saidIn(input, () => true).map((text) => text.toLowerCase());
  const wasThere =
    given.some((text) => text.includes((id ?? "").toLowerCase())) ||
    saidIn(answer, isNumber).some((number) => given.includes(number.toLowerCase()));
  // The first message of a conversation can have the same ID as the conversation.
  const isOfPlace = idsWhere(isPlaceId).some((place) => place === id);
  return id && others.length === 0 && !isOfPlace && !wasThere ? [id] : [];
}

/** What a server answered. It can give its data and then the same again as text. */
function answerOf(text: string): Json {
  const [data = "", ...others] = text.split("\n");
  const [value = text, ...more] = valuesOf({ data, blocks: [others.join("\n")] });
  return more.length > 0 ? valueOf(text) : value;
}

/**
 * What a call made, as hashes, because it can have been in a private thread. `made` are the IDs that its
 * answer does not name.
 */
export function writtenBy(
  server: string,
  { input, answer, made = [] }: { input: unknown; answer: Json; made?: Array<string> | undefined },
): Array<string> {
  const asked = z.json().parse(input);
  const ids = [...made, ...madeIn(asked, typeof answer === "string" ? answerOf(answer) : answer)];
  // In one order, so that two calls about the same things wait for each other and not in a circle.
  return [
    ...new Set(ids.flatMap((id) => (isCommon(id) ? [] : [identityOf(server, id)]))),
  ].toSorted();
}
