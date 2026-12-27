import { z } from "zod";

export const secretWords =
  /pass(?:word|wd|code|phrase|wort)|secret|token|api.?key|(?:access|private).?key|one.?time|card.?n(?:umber|o\b)|karten?nummer|kennwort|geheimzahl|pr(?:ü|ue)f(?:ziffer|nummer)|(?<!postal[ _-]?|zip[ _-]?|promo[ _-]?|discount[ _-]?)code\b|(?:account|security|karten?|access).?pin|\b(?:(?:m|sms|chip|photo|push|i)?tan|pwd|otp|totp|pin|cvv|cvc|csc|ssn|2fa|mfa)\b/iu;

const report = z.object({ field: z.string(), password: z.string() });

/** What was typed into each password field since the browser started, in memory only. */
const passwords = new Map<string, string>();

/** Takes what the script in a page reports with each change of a password field. */
export function rememberPassword(reported: unknown) {
  const { data } = report.safeParse(reported);
  if (data) {
    passwords.set(data.field, data.password.toWellFormed());
  }
}

/** A form can put a password into an address, and a page can repeat it. Shorter ones are ordinary words. */
export function hidePasswords(text: string) {
  const forms = [...new Set(passwords.values())]
    .flatMap((password) =>
      password.length < 4
        ? []
        : [
            password,
            encodeURIComponent(password),
            new URLSearchParams([["", password]]).toString().slice(1),
            JSON.stringify(password).slice(1, -1),
          ],
    )
    .toSorted((a, b) => b.length - a.length);
  return forms.reduce((rest, form) => rest.replaceAll(form, "(hidden)"), text);
}
