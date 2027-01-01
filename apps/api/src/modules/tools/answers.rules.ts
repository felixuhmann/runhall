import { createHash } from "node:crypto";
import { z } from "zod";

export type Json = z.core.util.JSONType;
export type Fields = Record<string, Json>;
export const isFields = (value: Json | undefined): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const hash = (...of: Array<string>) =>
  createHash("sha256").update(JSON.stringify(of)).digest("base64url").slice(0, 12);

/** With the fields of everything in it by name. A server can send the same in another order. */
export function inOrder(value: Json): Json {
  if (Array.isArray(value)) {
    return value.map(inOrder);
  }
  return isFields(value)
    ? Object.fromEntries(
        Object.entries(value)
          .toSorted(([one], [other]) => (one < other ? -1 : 1))
          .map(([key, inner]) => [key, inOrder(inner)]),
      )
    : value;
}

const MOMENT =
  /^(?:\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}.*)?|(?:[A-Z][a-z]{2}, )?\d{1,2} [A-Z][a-z]{2} \d{4} .+)$/u;
/** When a value is nothing but a time, that time. */
export function momentOf(value: Json): number | null {
  if (typeof value === "string") {
    const at = MOMENT.test(value) ? Date.parse(value) : Number.NaN;
    return Number.isNaN(at) ? null : at;
  }
  return null;
}

/** Where the next page begins and how often the server was asked says nothing about what is there. */
export const isAboutAnswer = (key: string) =>
  /(?:token|cursor|etag|(?:request|trace|history)_?id)$/iu.test(key);
/** Who wrote last says nothing beside what they wrote. */
export const isAboutEdit = (key: string) =>
  /^last_?edit(?:ed)?(?:_?by|or)?$|(?:updated|modified|edited|changed)_?by$/iu.test(key);
export const isOwnId = (key: string) => /^(?:_?id|uid|uuid|guid|key|issue)$/iu.test(key);
/** Such as threadId, which can also be that of something else. */
export const isOtherId = (key: string) =>
  /(?:[a-z]I[dD]|_id)$/u.test(key) && !isOwnId(key) && !isAboutAnswer(key);
export const isAddress = (key: string) => /^(?:url|link|href|uri|path)$/iu.test(key);
/** Where something is, and not what it is. */
export const isPlace = (key: string) =>
  /^(?:thread|conversation|chat|channel|parent|calendar|folder|project|user|account|team|workspace)_?id$/iu.test(
    key,
  );

/** Of an issue, or of what it is about, such as a comment. */
export const isIssue = (key: string) => /^issue$/iu.test(key);

/** A text or a number in words, and nothing for anything else. */
export const said = (value: Json): Array<string> => {
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  return text ? [text] : [];
};
export interface Name {
  key: string;
  id: string;
}
/**
 * The IDs that name the thing itself. An email also says in which conversation it is, and a comment on
 * which issue, so these only count when there is no other. More than one leaves open which it is.
 */
export function namesOf(fields: Fields): Array<Name> {
  const ids = Object.entries(fields).flatMap(([key, value]) =>
    said(value).map((id) => ({ key, id })),
  );
  const kinds = [
    ids.filter(({ key }) => isOwnId(key) && !isIssue(key)).slice(0, 1),
    ids.filter(({ key }) => isIssue(key)),
    ids.filter(({ key }) => isOtherId(key) && !isPlace(key)),
    ids.filter(({ key }) => isOtherId(key)),
    ids.filter(({ key }) => isAddress(key)).slice(0, 1),
  ];
  return kinds.find((some) => some.length > 0) ?? [];
}

export const wordsIn = (key: string) =>
  key
    .split(/(?=[A-Z])|[_\- ]/u)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
const PUT_ON =
  /^(?:label|tag|categor|assignee|member|attendee|participant|recipient|follower|watcher|subscriber|reviewer|owner|relation|dependenc|link|milestone|reaction|attachment)/u;
/** What someone puts on a thing, such as `label` for addLabelIds. It is nothing that happens in it. */
export const putOn = (key: string): string | undefined =>
  wordsIn(key).flatMap((word) => PUT_ON.exec(word) ?? [])[0];
/** The same for a field that a call is given and that the thing has afterwards. */
export const fieldNamed = (key: string) => putOn(key) ?? wordsIn(key).join("");

const parsed = (text: string): Json | undefined => {
  try {
    return inOrder(z.json().parse(JSON.parse(text)));
  } catch {
    return undefined;
  }
};

/** The fields of a block, and everything in them except its lists. */
const shape = (block: Fields) =>
  JSON.stringify(
    Object.entries(block).map(([key, inner]) => [key, Array.isArray(inner) ? "list" : inner]),
  );
/** One list in several blocks is the same as in one, also when it stands in the same field of each. */
function joined(blocks: Array<Json>): Json {
  if (!blocks.every(isFields)) {
    return blocks.flatMap((block) => (Array.isArray(block) ? block : [block]));
  }
  const [first = {}] = blocks;
  const areLists =
    blocks.every((block) => shape(block) === shape(first)) &&
    Object.values(first).some(Array.isArray) &&
    // Rows with a text and a list in them stay rows.
    blocks.every((block) =>
      Object.values(block).every((inner) =>
        Array.isArray(inner) ? inner.every(isFields) : typeof inner !== "string",
      ),
    );
  return areLists
    ? Object.fromEntries(
        Object.entries(first).map(([key, inner]) => [
          key,
          Array.isArray(inner) ? blocks.flatMap((block) => block[key] ?? []) : inner,
        ]),
      )
    : blocks;
}

/**
 * What an answer says. A server gives its data and the same again as text, or one text for each entry,
 * and all of that comes as one text with a line break between.
 */
export function valueOf(text: string): Json {
  const one = parsed(text);
  if (one !== undefined) {
    return one;
  }
  const many = parsed(`[${text.replaceAll(/([}\]])\n(?=[{[])/gu, "$1,")}]`);
  const blocks = Array.isArray(many) ? many : [parsed(text.split("\n", 1)[0] ?? "") ?? null];
  const [first = null, ...others] = blocks;
  if (!isFields(first) && !Array.isArray(first)) {
    return text;
  }
  const inFirst = JSON.stringify(first);
  const isRepeated = others.every((other) => inFirst.includes(JSON.stringify(other)));
  return isRepeated ? first : joined([first, ...others]);
}

const ONE_LINE_ERROR = /^\s*error\b.*$/iu;
const isError = (key: string) => /^errors?$/iu.test(key);
const isSuccess = (key: string) => /^(?:success|ok)$/iu.test(key);
export const isAboutSuccess = (key: string) => isError(key) || isSuccess(key);
const ABOUT_ERRORS = /^(?:message|details?|(?:status_?|error_?)?code)$/iu;
/** Such as a list without entries, its count and that there is no next page. */
const isEmpty = (value: Json): boolean =>
  !value || (typeof value === "object" && Object.values(value).every(isEmpty));
/**
 * Whether the answer says that something went wrong, though the server calls it an answer. `alone` is one
 * that shows nothing else. A job that failed has an error too, beside its other values.
 */
export function errorIn(value: Json): "alone" | "beside" | null {
  if (typeof value === "string") {
    return ONE_LINE_ERROR.test(value) ? "alone" : null;
  }
  if (Array.isArray(value)) {
    const isAlone = value.every((one) => isEmpty(one) || errorIn(one) === "alone");
    return isAlone && !isEmpty(value) ? "alone" : null;
  }
  if (!isFields(value)) {
    return null;
  }
  const hasError = Object.entries(value).some(([key, inner]) =>
    isSuccess(key) ? inner === false : isError(key) && !isEmpty(inner),
  );
  const isAlone = Object.entries(value).every(
    ([key, inner]) =>
      isAboutSuccess(key) ||
      ABOUT_ERRORS.test(key) ||
      isAboutAnswer(key) ||
      isEmpty(inner) ||
      (/^status$/iu.test(key) && (typeof inner === "number" || inner === "error")),
  );
  return hasError ? (isAlone ? "alone" : "beside") : null;
}
