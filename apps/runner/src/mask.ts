import { createHash } from "node:crypto";
import { MAC_TEXT_LIMIT } from "@company/shared";
import type { MacCall } from "@company/shared";

/** Bytes of one call, or of its result, that leave this computer. */
export const SHOWN_BYTES = 8 * 1024;
const MASKED = "[masked]";

const KEY = "(?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?";
/** Things that sign someone in. Each keeps what is in its first group. */
const secrets = [
  new RegExp(`()-----BEGIN ${KEY}-----[\\s\\S]*?(?:-----END ${KEY}-----|$)`, "gu"),
  /()\bsk-[\w-]{16,}/gu,
  /()\b(?:gh[oprsu]_|github_pat_)\w{16,}/gu,
  /()\bxox[a-z]-[\w-]{10,}/gu,
  /()\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/gu,
  /()\bAIza[\w-]{30,}/gu,
  /()\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/gu,
  /(\bBearer\s+)[\w.~+/=-]{16,}/giu,
  /(:\/\/[^\s/:@]*:)[^\s/@]+(?=@)/gu,
  // Quotes can be escaped, because this also reads JSON.
  /(\b[\w-]*(?:password|passwd|secret|token|api[_-]?key)(?:\\?["'])?\s*[=:]\s*(?:\\?["'])?)(?!\s|\[masked\])[^\s"'\\,;&]{4,}/giu,
];

/** Leaves out what signs someone in. Everything that leaves this computer comes through here. */
export const masked = (text: string): string =>
  secrets.reduce((rest, pattern) => rest.replace(pattern, `$1${MASKED}`), text);

/** The same while the model still writes, without the end that can turn out to be a key. */
export function maskedDraft(text: string): string {
  const key = text.lastIndexOf("-----BEGIN");
  const isOpen = key !== -1 && !text.slice(key).includes("-----END");
  const known = isOpen ? text.slice(0, key) : text;
  return masked(known.slice(0, known.search(/\S*$/u)));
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
  const all = masked(text).replaceAll("\0", "").toWellFormed();
  const start = cutAt(all, SHOWN_BYTES);
  const note = `\n[Cut here. It has ${Buffer.byteLength(text).toLocaleString("en")} bytes in all.]`;
  return (start === all ? all : start + note).slice(0, MAC_TEXT_LIMIT);
}

type Input = MacCall["input"];
type Json = Input[string];

const isRecord = (value: Json): value is Input =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The same for equal inputs, in whatever order their fields are. */
const inOrder = (input: Input) =>
  JSON.stringify(input, (_, value: Json) =>
    isRecord(value)
      ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );

const isSecretName = (name: string) =>
  masked(name + "=".padEnd(20, "x")) !== name + "=".padEnd(20, "x");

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
    const clean = isSecretName(name) ? MASKED : masked(text);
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

/** The input of a call of Runhall's. The model can copy a key into a page. */
export const maskedInput = (input: Input) => shownInput(input, Infinity).input;

/** A call of a tool of the harness, as Runhall may see it. */
export const macCallOf = (tool: string, input: Input, platform: MacCall["platform"]): MacCall => ({
  tool: masked(tool).slice(0, 200),
  platform,
  sha: createHash("sha256").update(inOrder(input)).digest("hex"),
  ...shownInput(input, SHOWN_BYTES),
});
