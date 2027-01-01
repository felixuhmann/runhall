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
const isAboutAnswer = (key: string) =>
  /(?:token|cursor|etag|(?:request|trace|history)_?id)$/iu.test(key);
/** Who wrote last says nothing beside what they wrote. */
const isAboutEdit = (key: string) =>
  /^last_?edit(?:ed)?(?:_?by|or)?$|(?:updated|modified|edited|changed)_?by$/iu.test(key);
export const isOwnId = (key: string) => /^(?:_?id|uid|uuid|guid|key|issue)$/iu.test(key);
/** Such as threadId, which can also be that of something else. */
export const isOtherId = (key: string) =>
  /(?:[a-z]I[dD]|_id)$/u.test(key) && !isOwnId(key) && !isAboutAnswer(key);
export const isAddress = (key: string) => /^(?:url|link|href|uri|path)$/iu.test(key);
/** What something stands in or belongs to, and not what it is. */
const isPlace = (key: string) =>
  /^(?:thread|conversation|chat|channel|parent|calendar|event|issue|folder|project|user|account|team|workspace)(?:_?id)?$/iu.test(
    key,
  );
/** Whether a field has the ID of the thing itself. `around` is the field in which that thing stands. */
export const isItsId = (key: string, around: string) =>
  !isPlace(key) && (isOwnId(key) ? !isPlace(around) : isOtherId(key));
/** Whether it has the ID of what the thing stands in. */
export const isPlaceId = (key: string, around: string) =>
  (isOwnId(key) || isOtherId(key)) && !isItsId(key, around);

/** A text or a number in words, and nothing for anything else. */
export const said = (value: Json): Array<string> => {
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  return text ? [text] : [];
};
const wordsIn = (key: string) =>
  key
    .split(/(?=[A-Z])|[_\- ]/u)
    .filter(Boolean)
    .map((word) => word.toLowerCase());

const COUNTS = new Set(
  "count items limit offset page remaining results size total unread".split(" "),
);
/** Such as unreadCount or total, which say again how many entries there are, or hasMore. */
export function isCounter(key: string, value: Json): boolean {
  const words = wordsIn(key);
  return typeof value === "boolean"
    ? words.includes("more") || words.includes("next")
    : typeof value === "number" &&
        // Gmail says resultSizeEstimate.
        (COUNTS.has(words.at(-1) ?? "") || key.endsWith("SizeEstimate"));
}
/**
 * What can be new in a thing. Who wrote last, and that there are more comments than these, cannot. A list
 * is never such a hint, whatever its name.
 */
export const fieldsIn = (fields: Fields) => {
  const lists = new Set(
    Object.entries(fields).flatMap(([key, value]) =>
      Array.isArray(value) ? [`more${wordsIn(key).join("")}`] : [],
    ),
  );
  return Object.entries(fields).filter(
    ([key, value]) =>
      !isAboutEdit(key) &&
      (Array.isArray(value) ||
        (!isAboutAnswer(key) && (isFields(value) || !lists.has(wordsIn(key).join(""))))),
  );
};

const parsed = (text: string): Json | undefined => {
  try {
    return inOrder(z.json().parse(JSON.parse(text)));
  } catch {
    return undefined;
  }
};

/** What a tool answered: its data, and blocks that can say the same again or something else. */
export interface Shown {
  data: string | null;
  blocks: Array<string>;
}
/** What a text says: its data, or else the text. */
export const valueOf = (text: string): Json => parsed(text) ?? text;
/** Each block for itself. Only one that stands in the data already is left out. */
export function valuesOf({ data, blocks }: Shown): Array<Json> {
  const values = blocks.map(valueOf);
  if (data === null) {
    return values;
  }
  const first = valueOf(data);
  const inData = JSON.stringify(first);
  return [first, ...values.filter((value) => !inData.includes(JSON.stringify(value)))];
}

const ONE_LINE_ERROR = /^\s*error\b.*$/iu;
const isError = (key: string) => /^errors?$/iu.test(key);
const isSuccess = (key: string) => /^(?:success|ok)$/iu.test(key);
export const isAboutSuccess = (key: string) => isError(key) || isSuccess(key);
const ABOUT_ERRORS = /^(?:message|details?|(?:status_?|error_?)?code)$/iu;
/** Such as a list without entries, its count, its limit and that there is no next page. */
const isEmpty = (value: Json): boolean =>
  !value ||
  (typeof value === "object" &&
    Object.entries(value).every(([key, inner]) => isEmpty(inner) || isCounter(key, inner)));
/**
 * Whether the answer says that something went wrong, though the server calls it an answer. `alone` is one
 * that shows nothing else. A job that failed has an error too, beside its other values.
 */
export function errorIn(values: Array<Json>): "alone" | "beside" | null {
  const errors = values.map(errorOf);
  if (errors.every((error) => error === null)) {
    return null;
  }
  const isAlone = values.every((value, index) => isEmpty(value) || errors[index] === "alone");
  return isAlone ? "alone" : "beside";
}
function errorOf(value: Json): "alone" | "beside" | null {
  if (typeof value === "string") {
    return ONE_LINE_ERROR.test(value) ? "alone" : null;
  }
  if (!isFields(value)) {
    return null;
  }
  const hasError = Object.entries(value).some(([key, inner]) =>
    isSuccess(key) ? inner === false : isError(key) && !isEmpty(inner),
  );
  if (!hasError) {
    return null;
  }
  const isAlone = Object.entries(value).every(
    ([key, inner]) =>
      isAboutSuccess(key) ||
      ABOUT_ERRORS.test(key) ||
      isAboutAnswer(key) ||
      isCounter(key, inner) ||
      isEmpty(inner) ||
      (/^status$/iu.test(key) && (typeof inner === "number" || inner === "error")),
  );
  return isAlone ? "alone" : "beside";
}
