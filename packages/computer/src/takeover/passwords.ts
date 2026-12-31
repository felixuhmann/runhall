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

/** Everything is found in the original text first, so hiding one thing never takes away a part of another. */
export function hideAt(text: string, places: Array<Place>) {
  let shown = "";
  let hiddenUntil = 0;
  for (const [start, end] of places.toSorted(([a], [b]) => a - b)) {
    if (start >= hiddenUntil) {
      shown += text.slice(hiddenUntil, start) + "(hidden)";
    }
    hiddenUntil = Math.max(hiddenUntil, end);
  }
  return shown + text.slice(hiddenUntil);
}

/** Pages and addresses often show a number in groups. */
const between = String.raw`(?:[\s+-]|%20)?`;

/** A character as it is, in an address, in a form that was sent and in quotes. */
const formsOf = (character: string) =>
  [
    character,
    encodeURIComponent(character),
    new URLSearchParams([["", character]]).toString().slice(1),
    JSON.stringify(character).slice(1, -1),
  ].map((form) => form.replaceAll(/[\\^$.*+?()[\]{}|/]/gu, String.raw`\$&`));

/**
 * Finds passwords and codes. Shorter ones are ordinary words. The longest that begins somewhere covers
 * the others there.
 */
export function patternOf(words: Iterable<string>) {
  const forms = [...new Set(words)]
    .flatMap((word) => {
      const digits = word.replaceAll(/[\s-]/gu, "");
      const plain = /^\d+$/u.test(digits) ? digits : word;
      return plain.length < 4 ? [] : [plain];
    })
    .toSorted((a, b) => b.length - a.length)
    .map((word) =>
      Array.from(word, (it) => `(?:${[...new Set(formsOf(it))].join("|")})`).join(
        /^\d+$/u.test(word) ? between : "",
      ),
    );
  // Without any words it finds nothing.
  return new RegExp(`(?=(${[...forms, "(?!)"].join("|")}))`, "gu");
}

/** A form can put a password into an address, and a page can repeat it. */
export const hidePasswords = (text: string) =>
  hideAt(text, placesOf(text, patternOf(fields.values())));

/** The check digit that every card number has. */
function isCard(number: string) {
  const digits = (number.replaceAll("%20", "").match(/\d/gu) ?? []).toReversed().map(Number);
  const sum = digits.reduce((total, digit, index) => {
    const value = index % 2 === 0 ? digit : digit * 2;
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

/** One for each length, because a date or another number can follow. */
const cards = [14, 15, 16, 17, 18, 19].map(
  (length) =>
    new RegExp(
      String.raw`(?:(?<![\d%])|(?<=%[\dA-F]{2}))(?=([2-6](?:${between}\d){${length - 1}})(?!\d))`,
      "gu",
    ),
);

/** Also finds card numbers, whatever field or page they are in. */
export const placesOfSecrets = (text: string, words: RegExp) => [
  ...placesOf(text, words),
  ...cards.flatMap((card) => placesOf(text, card, isCard)),
];
