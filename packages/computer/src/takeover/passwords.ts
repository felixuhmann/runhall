import { z } from "zod";

/**
 * The second line of defence, after what a field says without words. Each names a kind of secret,
 * because “code”, “pin” and “token” alone name harmless things too. They count only as a whole label.
 */
export const secretWords = new RegExp(
  [
    String.raw`pass(?:word|wd|code|phrase|wort)|kennwort|geheimzahl|contrase[nñ]a|mot.?de.?passe`,
    String.raw`wachtwoord|\bsenha\b|\bhas[lł]o\b|(?<!palabras? )\bclave\b|secret(?!ar)|(?:seed|recovery).phrase`,
    String.raw`(?:verif\w*|securi\w*|auth\w*|confirm\w*|activation|recovery|backup|access|sms|otp|e-?mail)[ _-]?code`,
    String.raw`(?:sign.?in|log.?in|inlog|one.?time|einmal|anmelde|zugangs|freigabe|freischalt|aktivierungs)[ _-]?(?:code|pass)`,
    String.raw`(?:sicherheits|best[aä]tigungs|wiederherstellungs|beveiligings|bevestigings|toegangs)[ _-]?code`,
    String.raw`\b(?:c[oó]digo|codice|code|kod)[ -](?:d[ei] |d.)?(?:v[eé]ri|s[eé]cur|segur|sicur|ac[ce]|conn|conf|auten|weryf|bezp|dost|sms|potw)`,
    String.raw`\d.{0,3}(?:digits?|cifras?|cifre|chiffres|cijfers|cyfr)\b|\d.?stellige\w* (?:code|pin|zahl)|\bcode (?:from|aus)\b`,
    String.raw`(?:card|karten?|account|security|access|sim|bank|konto)[ _-]?pin\b|\bpin[ _-]?(?:code|number|nummer|eingeben)`,
    String.raw`(?:access|api|auth\w*|bearer|refresh|security)[ _-]?token|api.?key|(?:access|private|security).?key`,
    String.raw`card.?n(?:umber|o\b)|karten?nummer|pr(?:ü|ue)f(?:ziffer|nummer)`,
    String.raw`\b(?:(?:m|sms|chip|photo|push|i)?tan|pwd|otp|totp|cvv|cvc|csc|ssn|2fa|mfa)\b`,
    String.raw`^(?:pin|code|token)[\s:*]*$`,
  ].join("|"),
  "imu",
);

const report = z.object({ field: z.string(), password: z.string(), isWhole: z.boolean() });

/** What was typed into each password field since the browser started, in memory only. */
const fields = new Map<string, string>();

export const knownPasswords = () => fields.values();

/**
 * Takes what the script in a page reports with each change of a password field. Returns it when someone
 * was done with it and it was not only a part of one, which can be an ordinary word.
 */
export function rememberPassword(reported: unknown) {
  const { data } = report.safeParse(reported);
  if (!data) {
    return null;
  }
  const password = data.password.toWellFormed();
  fields.set(data.field, password);
  return data.isWhole ? password : null;
}

/** Where something begins and ends in a text. */
type Place = readonly [start: number, end: number];

/** Finds a pattern, or its first group where a pattern looks ahead to find places that overlap. */
export const placesOf = (
  text: string,
  pattern: RegExp,
  counts: (found: string) => boolean = () => true,
): Array<Place> =>
  [...text.matchAll(pattern)].flatMap(({ 0: whole, 1: found = whole, index }) =>
    counts(found) ? [[index, index + found.length] as const] : [],
  );

function replaceAt(text: string, places: Array<Place>, sign: (length: number) => string) {
  const joined: Array<[start: number, end: number]> = [];
  for (const [start, end] of places.toSorted(([a], [b]) => a - b)) {
    const last = joined.at(-1);
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      joined.push([start, end]);
    }
  }
  const shown = joined.map(
    ([start, end], index) => text.slice(joined[index - 1]?.[1] ?? 0, start) + sign(end - start),
  );
  return shown.join("") + text.slice(joined.at(-1)?.[1] ?? 0);
}

/** Everything is found in the original text first, so hiding one thing never takes away a part of another. */
export const hideAt = (text: string, places: Array<Place>) =>
  replaceAt(text, places, () => "(hidden)");

/** Stands for what is already found. Unicode keeps this one out of every text. */
export const BLANK = "\uFDD0";

/** Everything else stays at its place. */
export const blankAt = (text: string, places: Array<Place>) =>
  replaceAt(text, places, (length) => BLANK.repeat(length));

/** A word as it is, in quotes, in a form that was sent, and as pages and browsers write it into an address. */
const formsOf = (word: string) => [
  word,
  JSON.stringify(word).slice(1, -1),
  new URLSearchParams([["", word]]).toString().slice(1),
  encodeURIComponent(word),
  encodeURI(word),
  word.replaceAll(/[^!-~]|["#<>?^`{}]/gu, encodeURIComponent),
];

/** Every place, also those that overlap. A word can be as long as it wants, so it never becomes a pattern. */
function placesOfWord(text: string, word: string) {
  const places: Array<Place> = [];
  for (let start = text.indexOf(word); start !== -1; start = text.indexOf(word, start + 1)) {
    places.push([start, start + word.length]);
  }
  return places;
}

/**
 * Digits, and what separates groups of them: also the next line of a page, which begins with the role of
 * its element. In an address “%20” is a space, but its digits can also belong to a number.
 */
const numberParts = [
  /\d|"?\n *- [a-z]+(?: \[[^\]\n]*\])*:? "?|[\s+-]/gu,
  /\d|"?\n *- [a-z]+(?: \[[^\]\n]*\])*:? "?|[\s+-]|%20/gu,
];

const nextElement = /\n *- /u;

/** The digits of a text without what separates them, and where each of them stands in it. */
function digitsOf(text: string, parts: RegExp) {
  let digits = "";
  const at: Array<number> = [];
  let end = 0;
  for (const { 0: part, index } of text.matchAll(parts)) {
    if (index > end) {
      digits += " ";
      at.push(end);
    }
    if (/^\d$/u.test(part)) {
      digits += part;
      at.push(index);
    }
    end = index + part.length;
  }
  return { digits, at };
}

/** One place for each element of a page that shows some of these digits, so that the rest of it stays. */
function placesInElements(text: string, digits: Array<number>) {
  const [first = 0, last = first] = [digits[0], digits.at(-1)];
  if (!nextElement.test(text.slice(first, last))) {
    return [[first, last + 1] as const];
  }
  const starts = digits.filter(
    (at, index) => index === 0 || nextElement.test(text.slice(digits[index - 1], at)),
  );
  return starts.map((start, index) => {
    const next = starts[index + 1] ?? Infinity;
    return [start, (digits.findLast((at) => at < next) ?? start) + 1] as const;
  });
}

/** Finds numbers however their digits are grouped. Most have one of a few lengths, so many cost little. */
function placesOfNumbers(text: string, numbers: Set<string>) {
  const lengths = new Set([...numbers].map((number) => number.length));
  return numberParts.flatMap((parts) => {
    const { digits, at } = digitsOf(text, parts);
    const places: Array<Place> = [];
    for (const length of lengths) {
      for (let start = 0; start + length <= digits.length; start += 1) {
        if (numbers.has(digits.slice(start, start + length))) {
          places.push(...placesInElements(text, at.slice(start, start + length)));
        }
      }
    }
    return places;
  });
}

/** Finds places in a text. */
export type Search = (text: string) => Array<Place>;

/** Searches for passwords and codes. Shorter ones are ordinary words. */
export function searchFor(words: Iterable<string>): Search {
  const forms = new Set<string>();
  const numbers = new Set<string>();
  for (const word of new Set(words)) {
    const digits = word.replaceAll(/[\s-]/gu, "");
    if (/^\d{4,}$/u.test(digits)) {
      numbers.add(digits);
    }
    // Also a number, because what stands around it can look like a part of a page.
    if (word.length >= 4) {
      formsOf(word).forEach((form) => forms.add(form));
    }
  }
  return (text) => [
    ...[...forms].flatMap((form) => placesOfWord(text, form)),
    ...placesOfNumbers(text, numbers),
  ];
}

/** A form can put a password into an address, and a page can repeat it. */
export const hidePasswords = (text: string) => hideAt(text, searchFor(fields.values())(text));

/** The check digit that every card number has. */
function isCard(number: string) {
  const digits = (number.replaceAll("%20", "").match(/\d/gu) ?? []).toReversed().map(Number);
  const sum = digits.reduce((total, digit, index) => {
    const value = index % 2 === 0 ? digit : digit * 2;
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

/** Pages and addresses often show a number in groups. */
const between = String.raw`(?:[\s+-]|%20)?`;

/** One for each length, because a date or another number can follow. */
const cards = [14, 15, 16, 17, 18, 19].map(
  (length) => new RegExp(`(?=([2-6](?:${between}\\d){${length - 1}}))`, "gu"),
);

/** Whatever field or page they are in. One can touch another number only if that is `known` as a secret. */
export function placesOfCards(text: string, known: Array<Place>) {
  const starts = new Set(known.map(([start]) => start));
  const ends = new Set(known.map(([, end]) => end));
  return cards
    .flatMap((card) => placesOf(text, card))
    .filter(
      ([start, end]) =>
        (ends.has(start) ||
          /(?:^|\D|%[\dA-F]{2})$/u.test(text.slice(Math.max(0, start - 3), start))) &&
        (starts.has(end) || !/\d/u.test(text.charAt(end))) &&
        isCard(text.slice(start, end)),
    );
}
