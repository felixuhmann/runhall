import { createHash } from "node:crypto";
import { MAC_TEXT_LIMIT } from "@company/shared";
import type { MacCall } from "@company/shared";
import { forms, guesses, typed } from "./patterns.ts";

/** Bytes of one call, or of its result, that leave this computer. */
export const SHOWN_BYTES = 8 * 1024;
const MASKED = "[masked]";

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

const clean = (text: string) => text.replaceAll("\0", "").toWellFormed();

/** The same for the same call in the same folder. Nothing of it is masked before. */
export const shaOf = (input: object, folder: string): string =>
  createHash("sha256").update(inOrder({ input, folder })).digest("hex");

interface Masks {
  here: (text: string) => string;
  command: (text: string) => string;
}

/** The input of a call, masked and with as much of it as fits into `bytes`. */
function shownInput(input: Input, bytes: number, { here, command }: Masks) {
  let left = bytes;
  let isMasked = false;
  let isCut = false;
  const isSecretName = (name: string) => {
    const secret = name + "=".padEnd(20, "x");
    return here(secret) !== secret;
  };
  const hasRoom = () => {
    isCut ||= left <= 0;
    return left > 0;
  };
  const short = (text: string, name = "") => {
    const mask = name === "command" ? command : here;
    const masked = isSecretName(name) ? MASKED : mask(text);
    isMasked ||= masked !== text;
    const start = cutAt(masked, left);
    isCut ||= start !== masked;
    left -= Buffer.byteLength(start);
    return clean(start);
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

/**
 * What signs this computer in, by its value. `secrets` are those of now. An older one can still stand
 * somewhere, so none is forgotten.
 */
function signIns(secrets: () => Array<string>) {
  const known = new Set<string>();
  let isRead = false;
  const learn = () => {
    for (const value of secrets()) {
      // Something short could also be an ordinary word.
      if (value.length >= 16) {
        known.add(value);
      }
    }
  };
  learn();
  return {
    learn,
    /**
     * Reads them again for each part that leaves, because Codex renews its token in a process of its own.
     * Whatever has the new one came after it was saved. Once is enough for all that is masked together.
     */
    all: () => {
      if (!isRead) {
        learn();
        isRead = true;
        queueMicrotask(() => {
          isRead = false;
        });
      }
      return [...known];
    },
  };
}

/** Leaves out what signs someone in. `secrets` are the values that sign this computer in now. */
export function createMasker(secrets: () => Array<string>) {
  const own = signIns(secrets);
  const without = (patterns: Array<RegExp>) => (text: string) =>
    patterns.reduce(
      (rest, pattern) => rest.replace(pattern, `$1${MASKED}`),
      own.all().reduce((rest, value) => rest.replaceAll(value, MASKED), text),
    );
  /**
   * Leaves out what is a key by its form. Answers and the input of Runhall's tools need every other
   * character as the model wrote it, because they can be code.
   */
  const text = without(forms);
  /** Leaves out more, in what comes from this computer and what only a card shows. */
  const here = without([...forms, typed, ...guesses]);
  /** The same for a command, without `typed`. A person who allows it has to see what comes after. */
  const command = without([...forms, ...guesses]);
  const field = (words: string) => clean(text(words));

  return {
    /**
     * Reads what signs this computer in. Comes also before a program starts, because Codex can renew its
     * login before it says a word, and still have the one of before.
     */
    learn: own.learn,
    text,
    here,

    /** The same as `text` while the model still writes, without the end that can turn out to be a key. */
    draft: (words: string): string => {
      const key = words.lastIndexOf("-----BEGIN");
      const isOpen = key !== -1 && !words.slice(key).includes("-----END");
      const known = isOpen ? words.slice(0, key) : words;
      return text(known.slice(0, known.search(/(?<!\S)\S*$/u)));
    },

    /** What a tool here answered, masked and short. */
    result: (words: string): string => {
      const all = clean(here(words));
      const start = cutAt(all, SHOWN_BYTES);
      const bytes = Buffer.byteLength(words).toLocaleString("en");
      const note = `\n[Cut here. It has ${bytes} bytes in all.]`;
      return (start === all ? all : start + note).slice(0, MAC_TEXT_LIMIT);
    },

    /** The input of a call of Runhall's, as JSON. The model can copy a key into a page. */
    input: (input: Input): string =>
      JSON.stringify(input, (_, value: Json) => {
        if (typeof value === "string") {
          return field(value);
        }
        return isRecord(value)
          ? Object.fromEntries(Object.entries(value).map(([name, it]) => [field(name), it]))
          : value;
      }),

    /** A call of a tool of the harness, as Runhall may see it. */
    call: (tool: string, input: Input, platform: MacCall["platform"]): MacCall => ({
      tool: here(tool).slice(0, 200),
      platform,
      ...shownInput(input, SHOWN_BYTES, { here, command }),
    }),
  };
}
export type Masker = ReturnType<typeof createMasker>;
