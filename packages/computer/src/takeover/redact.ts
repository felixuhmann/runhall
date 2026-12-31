import type { RecordedAction } from "../contract.ts";
import { hideSecrets, hideWords, secretWords } from "./passwords.ts";

/** What was typed during the recording: codes, and the passwords that someone was done with. */
export interface Secrets {
  codes: Array<string>;
  passwords: Set<string>;
}

export const hide = (text: string, { codes, passwords }: Secrets) =>
  hideWords(hideSecrets(text, passwords), codes);

/** Letters and digits mixed at length are an identifier or a sign-in link rather than words. */
const isRandom = (part: string) => /(?=[a-z\d]*\d)(?=[a-z\d]*[a-z])[a-z\d]{12}/iu.test(part);

/** A key, unlike “Summerparty2026” or an email address. */
const isKey = (word: string) =>
  isRandom(word) && !word.includes("@") && /\d[a-z]+\d|[a-z]\d+[a-z]/iu.test(word);
const hideKeys = (text: string) =>
  text.replaceAll(/[\w@.+/=~-]{12,}/gu, (word) => (isKey(word) ? "(hidden)" : word));

/** They name harmless things too, so they hide only a number beside them. */
const codeWords = /\b(?:code|pin|token|c[oó]digo|codice|kod)\b/iu;

/** For what a page shows, such as “Copy code 482913” or “Your password is: hunter2”. */
function hideShown(text: string, secrets: Secrets) {
  const shown = hideKeys(hide(text, secrets));
  const isSecret = secretWords.test(text);
  const rest = isSecret ? shown.replace(/:\s.+$/su, ": (hidden)") : shown;
  return isSecret || codeWords.test(text)
    ? rest.replaceAll(/(?=[^\s"=[\]]*\d)[^\s"=[\]]{4,}/gu, "(hidden)")
    : rest;
}

const isControl = /^\s*- (?:button|link|textbox|combobox|checkbox|radio|tab|menuitem)\b/u;

/**
 * A page can show a new password or a code that nobody typed, also below its heading. The labels are
 * those of the page itself, because a password can be a word of one.
 */
export const withoutSecretLines = (page: string, secrets: Secrets) =>
  page
    .split("\n")
    .filter((line, index, lines) => {
      const above = lines[index - 1] ?? "";
      return !secretWords.test(line) && !(secretWords.test(above) && !isControl.test(above));
    })
    .map((line) => hideShown(line, secrets))
    .join("\n");

/** Leaves out what is secret in an action, and what is too long. */
export function cut(action: RecordedAction, isPassword: boolean, secrets: Secrets): RecordedAction {
  if (action.kind === "navigate") {
    return action;
  }
  const { role, name } = action.target;
  const target = {
    role: hide(role, secrets).slice(0, 40),
    name: hideShown(name, secrets).slice(0, 120),
  };
  switch (action.kind) {
    case "type":
    case "choose":
      return {
        ...action,
        target,
        value:
          isPassword || secretWords.test(name) || action.value === null
            ? null
            : hideKeys(hide(action.value, secrets)).slice(0, 2000),
      };
    case "upload":
      return { ...action, target, value: hideKeys(hide(action.value, secrets)).slice(0, 2000) };
    default:
      return { ...action, target };
  }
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
  return (origin + path.join("/") + (query.length > 0 ? "?" + query.join("&") : "")).slice(0, 2000);
}
