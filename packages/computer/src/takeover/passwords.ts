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

const report = z.object({ field: z.string(), password: z.string() });

/** What is in each password field, in memory only, and whether it is more than was there before. */
const fields = new Map<string, { password: string; isMore: boolean }>();
/** All of them since the browser started, also those that someone replaced after a wrong attempt. */
const replaced = new Set<string>();

/** Takes what the script in a page reports with each change of a password field. */
export function rememberPassword(reported: unknown) {
  const { data } = report.safeParse(reported);
  if (!data) {
    return;
  }
  const password = data.password.toWellFormed();
  const before = fields.get(data.field);
  // Leaving a field reports it once more.
  if (before?.password === password) {
    return;
  }
  // Not each part of one that is typed or deleted key by key, because a part can be an ordinary word.
  if (before?.isMore && !password.startsWith(before.password)) {
    replaced.add(before.password);
  }
  fields.set(data.field, { password, isMore: !before?.password.startsWith(password) });
}

const literally = (text: string) => text.replaceAll(/[\\^$.*+?()[\]{}|/]/gu, String.raw`\$&`);

/** Shorter ones are ordinary words. A page often shows a code in groups of digits. */
export function hideWords(text: string, words: Iterable<string>) {
  const forms = [...new Set(words)]
    .flatMap((word) =>
      word.length < 4
        ? []
        : /^\d+$/u.test(word)
          ? [word.replaceAll(/(?<=\d)(?=\d)/gu, String.raw`[\s-]?`)]
          : [
              word,
              encodeURIComponent(word),
              new URLSearchParams([["", word]]).toString().slice(1),
              JSON.stringify(word).slice(1, -1),
            ].map(literally),
    )
    .toSorted((a, b) => b.length - a.length);
  return forms.reduce((rest, form) => rest.replaceAll(new RegExp(form, "gu"), "(hidden)"), text);
}

/** A form can put a password into an address, and a page can repeat it. */
export const hidePasswords = (text: string) =>
  hideWords(text, [...replaced, ...[...fields.values()].map(({ password }) => password)]);

/** The check digit that every card number has. */
function isCard(number: string) {
  const digits = (number.match(/\d/gu) ?? []).toReversed().map(Number);
  const sum = digits.reduce((total, digit, index) => {
    const value = index % 2 === 0 ? digit : digit * 2;
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

/** Also hides card numbers, whatever field or page they are in. */
export const hideSecrets = (text: string) =>
  hidePasswords(text).replaceAll(/(?<!\d)[2-6](?:[ -]?\d){13,18}(?!\d)/gu, (number) =>
    isCard(number) ? "(hidden)" : number,
  );
