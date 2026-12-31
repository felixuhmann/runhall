import type { RecordedAction } from "../contract.ts";
import { BLANK, blankAt, hideAt, placesOf, placesOfCards, secretWords } from "./passwords.ts";
import type { Search } from "./passwords.ts";

/**
 * Letters and digits mixed at length are an identifier or a sign-in link rather than words. Twelve
 * characters with both are in every longer one, and looking no further keeps long texts fast.
 */
const isRandom = (part: string) =>
  /(?=[a-z\d]{0,11}\d)(?=[a-z\d]{0,11}[a-z])[a-z\d]{12}/iu.test(part);

/** A key, unlike “Summerparty2026” or an email address. */
const isKey = (word: string) =>
  isRandom(word) && !word.includes("@") && /\d[a-z]+\d|[a-z]\d+[a-z]/iu.test(word);
const placesOfKeys = (text: string) => placesOf(text, /[\w@.+/=~-]{12,}/gu, isKey);

/** They name harmless things too, so they hide only a number beside them. */
const codeWords = /\b(?:code|pin|token|c[oó]digo|codice|kod)\b/iu;

/**
 * What a label says is secret, such as “Copy code 482913” or “Your password is: hunter2”. What touches
 * a secret there is hidden with it.
 */
function placesBesideLabels(text: string) {
  const isSecret = secretWords.test(text);
  return [
    ...(isSecret ? placesOf(text, /(?<=:\s).+$/gsu) : []),
    ...(isSecret || codeWords.test(text)
      ? placesOf(text, /[^\s"=[\]]{4,}/gu, (word) => /\d/u.test(word) || word.includes(BLANK))
      : []),
  ];
}

/**
 * What is known to be secret, card numbers, and what else looks secret. A key can touch one of the
 * others and is then only recognised without it.
 */
function placesOfSecrets(text: string, known: Search, looksSecret: Search = () => []) {
  const words = known(text);
  const places = [...words, ...placesOfCards(text, words)];
  return [...places, ...looksSecret(text), ...looksSecret(blankAt(text, places))];
}

const inLabels: Search = (text) => [...placesOfKeys(text), ...placesBesideLabels(text)];

const isControl = /^\s*- (?:button|link|textbox|combobox|checkbox|radio|tab|menuitem)\b.*$/u;

/** Each element of a page begins a line with a dash. */
const elementsOf = (page: string) => page.split(/\n(?= *- )/u);

/** A code can stand in two elements, so only labels are looked at one by one. */
const inPages: Search = (page) => {
  const places = placesOfKeys(page);
  let offset = 0;
  for (const element of elementsOf(page)) {
    for (const [start, end] of placesBesideLabels(element)) {
      places.push([offset + start, offset + end]);
    }
    offset += element.length + 1;
  }
  return places;
};

/** `known` finds the passwords and codes. A page can also show a new one, also below its heading. */
export function hideInPage(page: string, known: Search) {
  const isLeftOut = elementsOf(page).flatMap((element, index, elements) => {
    const above = elements[index - 1] ?? "";
    const isSecret =
      secretWords.test(element) || (secretWords.test(above) && !isControl.test(above));
    return element.split("\n").map(() => isSecret);
  });
  // Each line stays one, because what the original says decides which of them are left out.
  const places = placesOfSecrets(page, known, inPages).flatMap(([start, end]) =>
    placesOf(page.slice(start, end), /[^\n]+/gu).map(
      ([from, to]) => [start + from, start + to] as const,
    ),
  );
  return hideAt(page, places)
    .split("\n")
    .filter((_, index) => !isLeftOut[index])
    .join("\n")
    .slice(0, 8000);
}

/** Leaves out what is secret in an action, and then what is too long. */
export function hideInAction(action: RecordedAction, known: Search): RecordedAction {
  const hide = (text: string, length: number, looksSecret?: Search) =>
    hideAt(text, placesOfSecrets(text, known, looksSecret)).slice(0, length);
  const url = hide(action.url, 2000);
  if (action.kind === "navigate") {
    return { ...action, url };
  }
  const target = {
    role: hide(action.target.role, 40),
    name: hide(action.target.name, 120, inLabels),
  };
  return "value" in action && action.value !== null
    ? { ...action, url, target, value: hide(action.value, 2000, placesOfKeys) }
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
