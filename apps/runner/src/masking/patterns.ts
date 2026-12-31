/** What people call something that signs in. Code says it too. */
const NAME = String.raw`(?:password|passwd|secret|token|(?:api|access|private|secret)[_-]?key)(?:\\?["'])?\s*`;
/** The end of a line, which is escaped in JSON. */
const END = String.raw`(?:\\r)?\\n|[\r\n]`;
/** What can stand before that sign: any character, signs that compare, or an arrow. */
const TYPE = String.raw`(?:(?!${END}|=)[^]|==+(?!=)|=>)`;
/**
 * From the sign after a name with a type to the value. It is no sign that compares, and no arrow. Only
 * when the line has none, it is the last of three or more, which someone can draw before a value. Each
 * run goes in one piece, because it can be split in so many ways that a long one would never end.
 */
const TYPED = String.raw`[?!]?:(?:${TYPE}{0,500}?|${TYPE}{0,499}==+)=(?![=>])[ \t]*`;
const KEY = "(?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?";
/**
 * What signs someone in and shows it by its form. Each keeps what is in its first group. An address
 * can have a placeholder where its password would be, such as $NAME, ${NAME}, {{name}} or <name>.
 */
export const forms = [
  new RegExp(`()-----BEGIN ${KEY}-----[\\s\\S]*?(?:-----END ${KEY}-----|$)`, "gu"),
  /()\bsk-[\w-]{16,}/gu,
  /()\b(?:gh[oprsu]_|github_pat_)\w{16,}/gu,
  /()\bxox[a-z]-[\w-]{10,}/gu,
  /()\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/gu,
  /()\bAIza[\w-]{30,}/gu,
  // Tries only the first eyJ of a word. The next one ends at the same place, so it would fail there too.
  /(?<![\w-])((?:(?!\beyJ)[\w-])*)\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/gu,
  /(:\/\/[^\s/:@]*:)(?!\$?\{[^\s/@]*\}@|\$[A-Za-z_]\w*@|<[^\s/@<>]+>@)[^\s/@]+(?=@)/gu,
];
/** With a type before the value, the rest of the line goes. Either can be anything. */
export const typed = new RegExp(String.raw`(${NAME}${TYPED})(?!\s)(?:(?!${END})[^])+`, "giu");
/** What only looks like it, from its name or its place. */
export const guesses = [
  /(\bBearer\s+)[\w.~+/=-]{16,}/giu,
  // The middle of a private key, which can come without its first line, and with numbers before each.
  /()(?<![\w+/])[\w+/]{64}(?:(?:\\r)?(?:\\n|\s)+(?:\d+(?:→|\t|\\t))?[\w+/]{64})+(?:(?:\\r)?(?:\\n|\s)+(?:\d+(?:→|\t|\\t))?[\w+/]+={0,2})?(?![\w+/])/gu,
  // Quotes can be escaped, because this also reads JSON. Python can have a letter before them.
  new RegExp(
    String.raw`(${NAME}[=:]\s*[bfru]{0,2}(\\?["'${"`"}]))(?!\[masked\])(?:(?!\2)(?:\\.|[^\\\n]))+`,
    "giu",
  ),
  new RegExp(String.raw`(${NAME}[=:]\s*)(?!\s|\[masked\])[^\s"'\\,;&]{4,}`, "giu"),
];
