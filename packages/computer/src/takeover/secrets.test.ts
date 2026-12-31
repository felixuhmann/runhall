import { describe, expect, test } from "vite-plus/test";
import {
  beginRecording,
  checkRecording,
  deleteRecording,
  endRecording,
  readRecording,
  record,
  recordPassword,
} from "./recording.ts";

const owner = { person: "mira", thread: "a" };
const SITE = "https://shop.test/";
const target = (name: string) => ({ role: "input", name });

const password = (field: string, ...words: Array<string>) => {
  for (const word of words) {
    recordPassword({ field, password: word, isWhole: true });
  }
};
const code = (value: string) =>
  record(SITE, { kind: "type", target: target("Numero"), value, isShort: true });

/**
 * What a page shows of each secret, how the secret is reported, and what the page shows with it. No two
 * of them share a word, because then the report of one would hide the other one too.
 */
const secrets: Record<string, [secret: string, report: () => void, shown?: string]> = {
  password: ["hunter 2&'ü", () => password("password", "hunter 2&'ü")],
  "replaced password": ["marlin", () => password("replaced", "marlin", "")],
  "extended password": [
    "seagull-tuesday",
    () => password("extended", "seagull", "seagull-tuesday", ""),
  ],
  "two passwords that overlap": [
    "tulips-monday-violet",
    () => password("both", "tulips-monday", "monday-violet", ""),
  ],
  "password that is a word of a label": ["code", () => password("label", "code", "")],
  PIN: ["4111", () => password("PIN", "4111", "")],
  "PIN in groups": ["73 91 55", () => password("groups", "739155", "")],
  code: ["482 913", () => code("482913")],
  "code typed in groups": ["605814", () => code("605 814")],
  "card number": ["4111 1111 1111 1111", () => {}],
  "card number with its date": ["4242 4242 4242 4242", () => {}, "4242 4242 4242 4242 12/27"],
  "card number that begins with a PIN": [
    "5500 0000 0000 0004",
    () => password("card", "5500", ""),
    "5500 5500 0000 0000 0004",
  ],
};

type Kept = ReturnType<typeof readRecording>;
const last = ({ actions }: Kept) => actions.findLast(({ url }) => url !== SITE);
const at = SITE + "here";

/** Puts it somewhere, and says what is left there. The words around it have to stay. */
const places = {
  "an address": [
    (it: string) => record(at + "/" + encodeURI(it) + "/end", { kind: "navigate" }),
    (kept: Kept) => last(kept)?.url.slice(at.length),
    "/end",
  ],
  "a label": [
    (it: string) => record(at, { kind: "click", target: target("Hello " + it) }),
    (kept: Kept) => JSON.stringify(last(kept)),
    "Hello ",
  ],
  "an ordinary field": [
    (it: string) => record(at, { kind: "type", target: target("Reference"), value: "My " + it }),
    (kept: Kept) => JSON.stringify(last(kept)),
    "My ",
  ],
  "a chosen option": [
    (it: string) => record(at, { kind: "choose", target: target("Option"), value: "One " + it }),
    (kept: Kept) => JSON.stringify(last(kept)),
    "One ",
  ],
  "the text of the page": [
    (it: string) => `- text: Hello\n- text: Saved ${it} today`,
    ({ page }: Kept) => page,
    "- text: Hello",
  ],
} as const;

/** Four characters are enough to count as readable. Groups of digits are read as one number. */
function readable(kept: string, secret: string) {
  const texts = [kept, decodeURI(kept)].flatMap((it) => [
    it,
    it.replaceAll(/(?<=\d)[ -](?=\d)/gu, ""),
  ]);
  const forms = [secret, secret.replaceAll(/(?<=\d)[ -](?=\d)/gu, "")];
  return forms.flatMap((form) =>
    Array.from({ length: Math.max(0, form.length - 3) }, (_, index) =>
      form.slice(index, index + 4),
    ).filter((part) => texts.some((text) => text.includes(part))),
  );
}

const reportAll = (except?: string) => {
  for (const [kind, [, report]] of Object.entries(secrets)) {
    if (kind !== except) {
      report();
    }
  }
};

describe.for(Object.entries(secrets))("%s", ([kind, [secret, report, shown = secret]]) => {
  describe.for(Object.entries(places))("in %s", ([, [show, read, around]]) => {
    // All others are known from the start, so that hiding them could take away a part of this one.
    test.for(["before", "after", "late"])("is hidden when it is reported %s", (when) => {
      beginRecording("table", owner);
      reportAll(kind);
      if (when === "before") {
        report();
      }
      const page = show(shown) ?? null;
      if (when === "after") {
        report();
      }
      endRecording(page);
      if (when === "late") {
        report();
      }
      checkRecording();
      const kept = read(readRecording("table")) ?? "";
      deleteRecording("table", owner);
      expect(kept).toContain("(hidden)");
      expect(kept).toContain(around);
      expect(readable(kept, secret)).toEqual([]);
    });
  });
});

test("a code that is typed beyond the limits of a recording is hidden in it", () => {
  beginRecording("full", owner);
  record(at, { kind: "click", target: target("Hello 220614") });
  for (let count = 0; count < 1000; count += 1) {
    record(SITE, { kind: "navigate" });
  }
  code("220614");
  endRecording(null);
  checkRecording();
  expect(readRecording("full").actions).toHaveLength(1000);
  expect(JSON.stringify(readRecording("full"))).not.toContain("220614");
});

/** Leaves room for four characters. */
const fill = (length: number) => "x".repeat(length - 5) + " ";

test("a secret is not cut in two where a text is too long", () => {
  beginRecording("long", owner);
  record(at + "/" + "x".repeat(2000 - at.length - 6) + "/marlin-cut", { kind: "navigate" });
  record(at, { kind: "click", target: target(fill(120) + "marlin-cut") });
  record(at, { kind: "type", target: target("Note"), value: fill(2000) + "marlin-cut" });
  endRecording(fill(8000) + "marlin-cut");
  password("cut", "marlin-cut");
  checkRecording();
  expect(JSON.stringify(readRecording("long"))).not.toContain("marl");
});
