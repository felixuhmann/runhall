import { createHash } from "node:crypto";
import { MAC_TEXT_LIMIT } from "@company/shared";
import type { MacCall } from "@company/shared";
import { signInsIn } from "../chatgpt/login.ts";

/** Bytes of one call, or of its result, that leave this computer. */
export const SHOWN_BYTES = 8 * 1024;
const MASKED = "[masked]";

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
const forms = [
  new RegExp(`()-----BEGIN ${KEY}-----[\\s\\S]*?(?:-----END ${KEY}-----|$)`, "gu"),
  /()\bsk-[\w-]{16,}/gu,
  /()\b(?:gh[oprsu]_|github_pat_)\w{16,}/gu,
  /()\bxox[a-z]-[\w-]{10,}/gu,
  /()\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/gu,
  /()\bAIza[\w-]{30,}/gu,
  /()\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/gu,
  /(:\/\/[^\s/:@]*:)(?!\$?\{[^\s/@]*\}@|\$[A-Za-z_]\w*@|<[^\s/@<>]+>@)[^\s/@]+(?=@)/gu,
];
/** With a type before the value, the rest of the line goes. Either can be anything. */
const typed = new RegExp(String.raw`(${NAME}${TYPED})(?!\s)(?:(?!${END})[^])+`, "giu");
/** What only looks like it, from its name or its place. */
const guesses = [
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

/** The folders of the devices whose key and login stay here. */
const devices = new Set<string>();
/** What signs this computer in, by its value. An older one can still stand somewhere. */
const own = new Set<string>();
let isRead = false;
function learn() {
  for (const value of [...devices].flatMap(signInsIn)) {
    // Something short could also be an ordinary word.
    if (value.length >= 16) {
      own.add(value);
    }
  }
}
/**
 * Keeps them out of all that is masked from now on. Comes also before each turn, because Codex can renew
 * its login before it says a word, and still have the one of before.
 */
export function hideSignIns(device: string) {
  devices.add(device);
  learn();
}
/**
 * Reads them again for each part that leaves, because Codex renews its token in a process of its own.
 * Whatever has the new one came after it was saved. Once is enough for all that is masked together.
 */
function readOwn() {
  if (isRead) {
    return;
  }
  learn();
  isRead = true;
  queueMicrotask(() => {
    isRead = false;
  });
}

function without(patterns: Array<RegExp>, text: string) {
  readOwn();
  return patterns.reduce(
    (rest, pattern) => rest.replace(pattern, `$1${MASKED}`),
    [...own].reduce((rest, value) => rest.replaceAll(value, MASKED), text),
  );
}

/**
 * Leaves out what is a key by its form. Answers and the input of Runhall's tools need every other
 * character as the model wrote it, because they can be code.
 */
export const masked = (text: string): string => without(forms, text);

/** Leaves out more, in what comes from this computer and what only a card shows. */
export const maskedHere = (text: string): string => without([...forms, typed, ...guesses], text);

/** The same for a command, without `typed`. A person who allows it has to see what comes after. */
const maskedCommand = (text: string) => without([...forms, ...guesses], text);

/** The same while the model still writes, without the end that can turn out to be a key. */
export function maskedDraft(text: string): string {
  const key = text.lastIndexOf("-----BEGIN");
  const isOpen = key !== -1 && !text.slice(key).includes("-----END");
  const known = isOpen ? text.slice(0, key) : text;
  return masked(known.slice(0, known.search(/(?<!\S)\S*$/u)));
}

/** As many whole characters as fit. */
function cutAt(text: string, bytes: number): string {
  if (Buffer.byteLength(text) <= bytes) {
    return text;
  }
  // A character that is cut in two becomes one that stands for nothing.
  return Buffer.from(text)
    .subarray(0, Math.max(bytes, 0))
    .toString()
    .replace(/\uFFFD+$/u, "");
}

/** What a tool here answered, masked and short. */
export function shownText(text: string): string {
  const all = maskedHere(text).replaceAll("\0", "").toWellFormed();
  const start = cutAt(all, SHOWN_BYTES);
  const note = `\n[Cut here. It has ${Buffer.byteLength(text).toLocaleString("en")} bytes in all.]`;
  return (start === all ? all : start + note).slice(0, MAC_TEXT_LIMIT);
}

type Input = MacCall["input"];
type Json = Input[string];

const isRecord = (value: Json): value is Input =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The same for equal inputs, in whatever order their fields are. */
const inOrder = (input: object) =>
  JSON.stringify(input, (_, value: Json) =>
    isRecord(value)
      ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );

const isSecretName = (name: string) =>
  maskedHere(name + "=".padEnd(20, "x")) !== name + "=".padEnd(20, "x");

/** The input of a call, masked and with as much of it as fits into `bytes`. */
function shownInput(input: Input, bytes: number) {
  let left = bytes;
  let isMasked = false;
  let isCut = false;
  const hasRoom = () => {
    isCut ||= left <= 0;
    return left > 0;
  };
  const short = (text: string, name = "") => {
    const mask = name === "command" ? maskedCommand : maskedHere;
    const clean = isSecretName(name) ? MASKED : mask(text);
    isMasked ||= clean !== text;
    const start = cutAt(clean, left);
    isCut ||= start !== clean;
    left -= Buffer.byteLength(start);
    return start.replaceAll("\0", "").toWellFormed();
  };
  const shown = (value: Json, name: string): Json => {
    if (typeof value === "string") {
      return short(value, name);
    }
    if (Array.isArray(value)) {
      return value.flatMap((it) => (hasRoom() ? [shown(it, name)] : []));
    }
    if (isRecord(value)) {
      return record(value);
    }
    left -= 8;
    return typeof value === "number" || typeof value === "boolean" ? value : null;
  };
  const record = (value: Input) =>
    Object.fromEntries(
      Object.entries(value).flatMap(([name, it]) =>
        hasRoom() ? [[short(name), shown(it, name)]] : [],
      ),
    );
  return { input: record(input), isMasked, isCut };
}

const cleaned = (text: string) => masked(text).replaceAll("\0", "").toWellFormed();
/** The input of a call of Runhall's, as JSON. The model can copy a key into a page. */
export const maskedInput = (input: Input): string =>
  JSON.stringify(input, (_, value: Json) => {
    if (typeof value === "string") {
      return cleaned(value);
    }
    return isRecord(value)
      ? Object.fromEntries(Object.entries(value).map(([name, it]) => [cleaned(name), it]))
      : value;
  });

/** The same for the same call in the same folder. Nothing of it is masked before. */
export const shaOf = (input: object, folder: string): string =>
  createHash("sha256").update(inOrder({ input, folder })).digest("hex");

/** A call of a tool of the harness, as Runhall may see it. */
export const macCallOf = (tool: string, input: Input, platform: MacCall["platform"]): MacCall => ({
  tool: maskedHere(tool).slice(0, 200),
  platform,
  ...shownInput(input, SHOWN_BYTES),
});
