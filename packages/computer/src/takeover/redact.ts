import type { RecordedAction } from "../contract.ts";
import { hideAt, placesOf, placesOfSecrets, secretWords } from "./passwords.ts";

/** Letters and digits mixed at length are an identifier or a sign-in link rather than words. */
const isRandom = (part: string) => /(?=[a-z\d]*\d)(?=[a-z\d]*[a-z])[a-z\d]{12}/iu.test(part);

/** A key, unlike “Summerparty2026” or an email address. */
const isKey = (word: string) =>
  isRandom(word) && !word.includes("@") && /\d[a-z]+\d|[a-z]\d+[a-z]/iu.test(word);
const placesOfKeys = (text: string) => placesOf(text, /[\w@.+/=~-]{12,}/gu, isKey);

/** They name harmless things too, so they hide only a number beside them. */
const codeWords = /\b(?:code|pin|token|c[oó]digo|codice|kod)\b/iu;

/** `words` finds the passwords and codes that are known. */
const hide = (text: string, words: RegExp) => hideAt(text, placesOfSecrets(text, words));

const hideValue = (text: string, words: RegExp) =>
  hideAt(text, [...placesOfSecrets(text, words), ...placesOfKeys(text)]);

/** For what a page shows, such as “Copy code 482913” or “Your password is: hunter2”. */
function hideShown(text: string, words: RegExp) {
  const isSecret = secretWords.test(text);
  return hideAt(text, [
    ...placesOfSecrets(text, words),
    ...placesOfKeys(text),
    ...(isSecret ? placesOf(text, /(?<=:\s).+$/gsu) : []),
    ...(isSecret || codeWords.test(text)
      ? placesOf(text, /(?=[^\s"=[\]]*\d)[^\s"=[\]]{4,}/gu)
      : []),
  ]);
}

const isControl = /^\s*- (?:button|link|textbox|combobox|checkbox|radio|tab|menuitem)\b/u;

/** A page can show a new password or a code that nobody typed, also below its heading. */
export const hideInPage = (page: string, words: RegExp) =>
  page
    .split("\n")
    .filter((line, index, lines) => {
      const above = lines[index - 1] ?? "";
      return !secretWords.test(line) && !(secretWords.test(above) && !isControl.test(above));
    })
    .map((line) => hideShown(line, words))
    .join("\n")
    .slice(0, 8000);

/** Leaves out what is secret in an action, and then what is too long. */
export function hideInAction(action: RecordedAction, words: RegExp): RecordedAction {
  const url = hide(action.url, words).slice(0, 2000);
  if (action.kind === "navigate") {
    return { ...action, url };
  }
  const target = {
    role: hide(action.target.role, words).slice(0, 40),
    name: hideShown(action.target.name, words).slice(0, 120),
  };
  return "value" in action && action.value !== null
    ? { ...action, url, target, value: hideValue(action.value, words).slice(0, 2000) }
    : { ...action, url, target };
}

/**
 * A form sent with GET puts a password into the next address, and links to sign in carry a token. Only
 * the names of the query stay.
 */
export function withoutSecrets(address: string) {
  if (!URL.canParse(address)) {
    return "";
  }
  const { protocol, origin, pathname, searchParams } = new URL(address);
  if (protocol !== "https:" && protocol !== "http:") {
    return protocol;
  }
  const path = pathname.split("/").map((part) => (isRandom(part) ? "…" : part));
  const query = [...new Set(searchParams.keys())].map((name) =>
    isRandom(name) ? "…" : name + "=…",
  );
  return origin + path.join("/") + (query.length > 0 ? "?" + query.join("&") : "");
}
