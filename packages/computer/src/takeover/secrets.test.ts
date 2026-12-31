import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import type { Recording } from "../contract.ts";

const owner = { person: "mira", thread: "a" };
const SITE = "https://shop.test/";
const at = SITE + "here";
const target = (name: string) => ({ role: "input", name });

/** Loaded again for each test, so that no password of another one is still known. */
const load = () => import("./recording.ts");
let computer: Awaited<ReturnType<typeof load>>;
beforeEach(async () => {
  vi.resetModules();
  computer = await load();
});
afterEach(() => {
  vi.doUnmock("./redact.ts");
  vi.restoreAllMocks();
});

const password = (field: string, ...words: Array<string>) => {
  for (const word of words) {
    computer.recordPassword({ field, password: word, isWhole: true });
  }
};
const code = (value: string) =>
  computer.record(SITE, { kind: "type", target: target("Numero"), value, isShort: true });

/**
 * What a page shows of each secret, how the secret is reported, and what the page shows around it. No two
 * of them share a word, because then the report of one would hide the other one too.
 */
const secrets: Record<string, [secret: string, report: () => void, around?: string]> = {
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
  "password that an address encodes in part": [
    "or[ch]id 7",
    () => password("part", "or[ch]id 7", ""),
  ],
  PIN: ["4111", () => password("PIN", "4111", "")],
  "PIN in groups": ["73 91 55", () => password("groups", "739155", "")],
  "number with a wide separator": ["1234 - 5678", () => password("wide", "1234 - 5678", "")],
  "number with two separators": ["8765--4321", () => password("two", "8765--4321", "")],
  "number that is shown in other groups": ["62 07  -  38", () => password("other", "6207--38", "")],
  code: ["482 913", () => code("482913")],
  "code typed in groups": ["605814", () => code("605 814")],
  // Looks like the role of an element of a page, with something in brackets after it.
  "code in brackets in a list": ["371946", () => code("371946"), "steps\n- enter [{}] to go on"],
  "password of digits in brackets in a list": [
    "85209631",
    () => password("brackets", "85209631", ""),
    "steps\n- enter [{}] to go on",
  ],
  "card number": ["4111 1111 1111 1111", () => {}],
  "card number with its date": ["4242 4242 4242 4242", () => {}, "{} 12/27"],
  "card number after a percent sign": ["4111111111111111", () => {}, "100%{}"],
  "card number that touches a PIN": ["99125105105105105100", () => password("touch", "9912", "")],
  "card number that begins with a PIN": [
    "5500 5500 0000 0000 0004",
    () => password("card", "5500", ""),
  ],
};

const last = ({ actions }: Recording) => {
  const action = actions.findLast(({ url }) => url !== SITE);
  return action && "target" in action ? action : undefined;
};
const valueOf = (kept: Recording) => {
  const action = last(kept);
  return action && "value" in action ? action.value : undefined;
};

/** Puts a text somewhere, and reads what is left there. */
const places = {
  "an address": [
    (it: string) =>
      computer.record(at + "/" + encodeURI(it) + "/end", {
        kind: "click",
        target: target("Next"),
      }),
    (kept: Recording) => last(kept)?.url,
    (it: string) => at + "/" + encodeURI(it) + "/end",
  ],
  "a label": [
    (it: string) => computer.record(at, { kind: "click", target: target("Hello " + it) }),
    (kept: Recording) => last(kept)?.target.name,
    (it: string) => "Hello " + it,
  ],
  "an ordinary field": [
    (it: string) =>
      computer.record(at, { kind: "type", target: target("Reference"), value: "My " + it }),
    valueOf,
    (it: string) => "My " + it,
  ],
  "a chosen option": [
    (it: string) =>
      computer.record(at, { kind: "choose", target: target("Option"), value: "One " + it }),
    valueOf,
    (it: string) => "One " + it,
  ],
  "the text of the page": [
    (it: string) => `- text: Hello\n- text: Saved ${it} today`,
    ({ page }: Recording) => page,
    (it: string) => `- text: Hello\n- text: Saved ${it} today`,
  ],
} as const;

/** A secret can be hidden in parts, with nothing but what separates groups of digits between them. */
const joined = (text: string | null | undefined) =>
  text?.replaceAll(/\(hidden\)(?:(?:[ -]|%(?:20)?)*\(hidden\))+/gu, "(hidden)");

const reportAll = (except: string) => {
  for (const [kind, [, report]] of Object.entries(secrets)) {
    if (kind !== except) {
      report();
    }
  }
};

describe.for(Object.entries(secrets))("%s", ([kind, [secret, report, around = "{}"]]) => {
  describe.for(Object.entries(places))("in %s", ([, [show, read, expected]]) => {
    // All others are known from the start, so that hiding them could take away a part of this one.
    describe.for([["alone"], ["with all others"]])("%s", ([company]) => {
      test.for(["before", "after", "late"])("is hidden when it is reported %s", (when) => {
        computer.beginRecording("table", owner);
        if (company === "with all others") {
          reportAll(kind);
        }
        if (when === "before") {
          report();
        }
        const page = show(around.replace("{}", secret)) ?? null;
        if (when === "after") {
          report();
        }
        computer.endRecording(page);
        if (when === "late") {
          report();
        }
        computer.checkRecording();
        expect(joined(read(computer.readRecording("table")))).toBe(
          expected(around.replace("{}", "(hidden)")),
        );
      });
    });
  });
});

/** Ends it when every page has reported, and returns what is left. */
function finish(page: string | null) {
  computer.endRecording(page);
  computer.checkRecording();
  return computer.readRecording("test");
}

test("a secret that has a part of another one in an address is hidden with all of it", () => {
  computer.beginRecording("test", owner);
  computer.record(at, { kind: "type", target: target("Note"), value: "x%26%26foam" });
  password("first", "x%26%26");
  password("second", "x&&foam");
  expect(valueOf(finish(null))).toBe("(hidden)");
});

test.for([
  ["482\n913", "(hidden)\n(hidden)"],
  ['- text: "482"\n- text: "913"', '- text: "(hidden)"\n- text: "(hidden)"'],
  [
    '- list:\n  - listitem: "4"\n  - listitem: "82"\n  - listitem: 913 is it',
    '- list:\n  - listitem: "(hidden)"\n  - listitem: "(hidden)"\n  - listitem: (hidden) is it',
  ],
])("a code that stands on several lines is hidden: %s", ([page = "", kept]) => {
  computer.beginRecording("test", owner);
  code("482913");
  expect(finish(page).page).toBe(kept);
});

test("a password that is in an address before someone is done with it is hidden there", () => {
  computer.beginRecording("test", owner);
  computer.recordPassword({ field: "a", password: "seagull", isWhole: false });
  computer.record(at + "/seagull", { kind: "navigate" });
  password("a", "marlin");
  expect(finish(null).actions).toEqual([{ kind: "navigate", url: at + "/(hidden)" }]);
});

test("a very long password is hidden, and many secrets and a long page take little time", () => {
  computer.beginRecording("test", owner);
  const long = "x&1".repeat(7000);
  password("long", long, "7".repeat(20_000));
  for (let count = 0; count < 1000; count += 1) {
    password("many", String(100_000 + count));
  }
  computer.record(at, { kind: "type", target: target("Note"), value: "7".repeat(20_000) });
  const lines = Array.from({ length: 600 }, (_, count) => `- text: Row ${count} has 100${count}`);
  const start = process.threadCpuUsage();
  const kept = finish([`- text: ${long}.`, "- text: 100 999", ...lines].join("\n"));
  // Microseconds.
  expect(process.threadCpuUsage(start).user).toBeLessThan(2_000_000);
  expect(kept.page).toMatch(/^- text: \(hidden\)\.\n- text: \(hidden\)\n- text: Row 0 has 1000\n/u);
  expect(valueOf(kept)).toBe("(hidden)");
});

test("what fails while a recording is checked keeps it back, and says nothing of what is in it", async () => {
  vi.resetModules();
  vi.doMock("./redact.ts", async (original) => ({
    ...(await original<object>()),
    hideInPage: (page: string) => {
      throw new Error("Failed on " + page);
    },
  }));
  computer = await load();
  const log = vi.spyOn(console, "error").mockReturnValue();
  computer.beginRecording("test", owner);
  password("a", "swordfish");
  computer.endRecording("- text: swordfish");
  computer.checkRecording();
  expect(computer.uncheckedRecording()).toBe("test");
  expect(() => computer.readRecording("test")).toThrow(
    /^The secrets in this recording are not hidden yet\. Try again\.$/u,
  );
  expect(log.mock.calls).toEqual([["The secrets of a recording could not be hidden."]]);
});

test("a code that is typed beyond the limits of a recording is hidden in it", () => {
  computer.beginRecording("test", owner);
  computer.record(at, { kind: "click", target: target("Hello 220614") });
  for (let count = 0; count < 1000; count += 1) {
    computer.record(SITE, { kind: "navigate" });
  }
  code("220614");
  const kept = finish(null);
  expect(kept.actions).toHaveLength(1000);
  expect(last(kept)?.target.name).toBe("Hello (hidden)");
});

/** Leaves room for four characters. */
const fill = (length: number) => "x".repeat(length - 5) + " ";

test("a secret is not cut in two where a text is too long", () => {
  computer.beginRecording("test", owner);
  computer.record(at + "/" + "x".repeat(2000 - at.length - 6) + "/marlin-cut", {
    kind: "navigate",
  });
  computer.record(at, { kind: "click", target: target(fill(120) + "marlin-cut") });
  computer.record(at, { kind: "type", target: target("Note"), value: fill(2000) + "marlin-cut" });
  computer.endRecording(fill(8000) + "marlin-cut");
  password("cut", "marlin-cut");
  computer.checkRecording();
  expect(JSON.stringify(computer.readRecording("test"))).not.toContain("marl");
});
