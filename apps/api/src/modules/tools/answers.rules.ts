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
export const isOwnId = (key: string) => /^(?:_?id|uid|uuid|guid|key|issue)$/iu.test(key);
/** Such as threadId, which can also be that of something else. */
export const isOtherId = (key: string) =>
  /(?:[a-z]I[dD]|_id)$/u.test(key) && !isOwnId(key) && !isAboutAnswer(key);
export const isAddress = (key: string) => /^(?:url|link|href|uri|path)$/iu.test(key);

const parsed = (text: string): Json | undefined => {
  try {
    return inOrder(z.json().parse(JSON.parse(text)));
  } catch {
    return undefined;
  }
};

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
  return isRepeated ? first : [first, ...others];
}

const ONE_LINE_ERROR = /^\s*error\b.*$/iu;
const ABOUT_ERRORS = /^(?:errors?|message|details?|(?:status_?|error_?)?code|success|ok)$/iu;
/**
 * Whether the answer says that something went wrong, though the server calls it an answer. `alone` is one
 * that says nothing else. A job that failed has an error too, beside its other values.
 */
export function errorIn(value: Json): "alone" | "beside" | null {
  if (typeof value === "string") {
    return ONE_LINE_ERROR.test(value) ? "alone" : null;
  }
  if (!isFields(value)) {
    return null;
  }
  const isError = Object.entries(value).some(([key, inner]) =>
    /^(?:success|ok)$/iu.test(key) ? inner === false : /^errors?$/iu.test(key) && Boolean(inner),
  );
  const isAlone = Object.entries(value).every(
    ([key, inner]) =>
      ABOUT_ERRORS.test(key) ||
      (/^status$/iu.test(key) && (typeof inner === "number" || inner === "error")),
  );
  return isError ? (isAlone ? "alone" : "beside") : null;
}
