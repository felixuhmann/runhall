import { expect, test, vi } from "vite-plus/test";
import { rememberPassword } from "./passwords.ts";
import {
  beginRecording,
  checkOwner,
  currentRecording,
  deleteRecording,
  endRecording,
  forgetOldRecording,
  fullRecording,
  readRecording,
  record,
} from "./recording.ts";
import { withoutSecrets } from "./redact.ts";

const owner = { person: "mira", thread: "a" };

test.for([
  [
    "https://bank.test/pay?user=mira&password=hunter2#top",
    "https://bank.test/pay?user=…&password=…",
  ],
  ["https://app.test/reset/k3J9xQ2mZ81bVt77aLpW/new", "https://app.test/reset/…/new"],
  ["https://app.test/in?k3J9xQ2mZ81bVt77aLpW", "https://app.test/in?…"],
  ["https://mira:hunter2@app.test/", "https://app.test/"],
  ["data:text/html,hunter2", "data:"],
  [
    "https://app.test/how-to-send-your-expense-report-for-2026/42",
    "https://app.test/how-to-send-your-expense-report-for-2026/42",
  ],
])("an address is recorded without what could be a secret: %s", ([address = "", kept]) => {
  expect(withoutSecrets(address)).toBe(kept);
});

test("the computer also checks the label of a field and the keys a page reports", () => {
  beginRecording("test", owner);
  const url = "https://example.test/";
  const target = { role: "input", name: "Verification code" };
  record(url, { kind: "type", target, value: "123456" });
  record(url, { kind: "press", target, key: "1" });
  endRecording(null);
  expect(readRecording("test").actions).toEqual([{ kind: "type", target, value: null, url }]);
});

test("an action keeps only what can be public of its address", () => {
  rememberPassword({ field: "address", password: "hunter-4417" });
  beginRecording("address", owner);
  record("https://shop.test/hunter-4417/k3J9xQ2mZ81bVt77aLpW?code=1234", { kind: "navigate" });
  // Before its end, which hides secrets once more.
  expect(readRecording("address").actions).toEqual([
    { kind: "navigate", url: "https://shop.test/(hidden)/…?code=…" },
  ]);
  endRecording(null);
});

const visit = () => record("https://example.test/", { kind: "navigate" });

test("recording stops accepting actions after ten minutes or a thousand actions", () => {
  vi.useFakeTimers();
  try {
    beginRecording("short", owner);
    visit();
    vi.advanceTimersByTime(600_001);
    visit();
    expect(fullRecording()).toBe("short");
    expect(readRecording("short").actions).toHaveLength(1);
    endRecording(null);
    beginRecording("many", owner);
    for (let count = 0; count < 1001; count += 1) {
      visit();
    }
    expect(fullRecording()).toBe("many");
    expect(readRecording("many").actions).toHaveLength(1000);
  } finally {
    endRecording(null);
    vi.useRealTimers();
  }
});

const field = (name: string) => ({ role: "input", name });

test("a secret is hidden in what came before it, in names, in card numbers and on the last page", () => {
  beginRecording("late", owner);
  const url = "https://example.test/in/hunter-late";
  record(url, { kind: "type", target: field("User"), value: "hunter-late" });
  rememberPassword({ field: "late", password: "hunter-late" });
  rememberPassword({ field: "code", password: "482913" });
  record(url, { kind: "click", target: { role: "button", name: "Hello hunter-late, 482 913" } });
  record(url, { kind: "click", target: { role: "button", name: "Copy code 771204" } });
  record(url, { kind: "type", target: field("Note"), value: "4111 1111 1111 1111" });
  record(url, { kind: "type", target: field("Order"), value: "4111 1111 1111 1112" });
  endRecording("- heading “Saved 27”\n- text: 482-913\n- text: Your new password is swordfish");
  const kept = readRecording("late");
  expect(kept.page).toBe("- heading “Saved 27”\n- text: (hidden)");
  expect(
    kept.actions.map((it) => ("value" in it ? it.value : "target" in it && it.target.name)),
  ).toEqual([
    "(hidden)",
    "Hello (hidden), (hidden)",
    "Copy code (hidden)",
    "(hidden)",
    "4111 1111 1111 1112",
  ]);
  expect(JSON.stringify(kept)).not.toMatch(/hunter|swordfish|482|771204/u);
});

test("a secret that is reported after the end is hidden in what is read later", () => {
  beginRecording("after", owner);
  record("https://example.test/in/swordfish-after", { kind: "navigate" });
  endRecording("- text: Hello swordfish-after");
  rememberPassword({ field: "after", password: "swordfish-after" });
  expect(readRecording("after")).toEqual({
    state: "ended",
    actions: [{ kind: "navigate", url: "https://example.test/in/(hidden)" }],
    page: "- text: Hello (hidden)",
  });
});

/** What is kept of a value that someone types into a field, and of the same value on the last page. */
function typed(name: string, value: string, isShort = false) {
  beginRecording("typed", owner);
  record("https://example.test/", { kind: "type", target: field(name), value, isShort });
  endRecording(`- text: Saved ${value}`);
  const { actions, page } = readRecording("typed");
  deleteRecording("typed", owner);
  return [actions[0]?.kind === "type" ? actions[0].value : undefined, page];
}

test.for([
  // Nothing but the field and the value say that these are secret.
  ["Numero", "731902", true],
  ["Numero", "731 902", true],
  ["Reference", "sk_live_51HabcDEFghiJKL77", false],
  ["Código de verificación", "731902", false],
] as const)("%s: %s is hidden, also on the last page", ([name, value, isShort]) => {
  const [kept, page] = typed(name, value, isShort);
  expect(kept ?? "(hidden)").toBe("(hidden)");
  expect(page).not.toContain(value);
});

test.for([
  ["Postcode", "80331", true],
  ["Amount", "2500", true],
  ["Order code", "48213", false],
  ["Pin board", "Office", false],
  ["Title", "Summerparty2026", false],
  ["Email", "maria1985mueller@example.test", false],
] as const)("%s: %s is kept", ([name, value, isShort]) => {
  expect(typed(name, value, isShort)).toEqual([value, `- text: Saved ${value}`]);
});

test("a secret that a page shows is hidden where someone clicks it and on the last page", () => {
  beginRecording("shown", owner);
  for (const name of ["sk_live_51HabcDEFghiJKL77", "Your new password is: Hunter2!x9", "Help"]) {
    record("https://example.test/", { kind: "click", target: { role: "code", name } });
  }
  endRecording(
    [
      '- heading "Your API key" [level=2]',
      "- code: hunter-key",
      '- link "Forgot password?"',
      "- paragraph: Enter code 771204",
      '- heading "Order 31 is placed" [level=1]',
    ].join("\n"),
  );
  const { actions, page } = readRecording("shown");
  expect(actions.map((it) => "target" in it && it.target.name)).toEqual([
    "(hidden)",
    "Your new password is: (hidden)",
    "Help",
  ]);
  expect(page).toBe('- paragraph: Enter code (hidden)\n- heading "Order 31 is placed" [level=1]');
});

test("a recording belongs to one person in one thread, and is gone five minutes after its end", () => {
  vi.useFakeTimers();
  try {
    beginRecording("own", owner);
    visit();
    for (const other of [
      { person: "jay", thread: "a" },
      { person: "mira", thread: "b" },
    ]) {
      expect(() => checkOwner("own", other)).toThrow("no recording");
      expect(() => beginRecording("own", other)).toThrow("no recording");
      deleteRecording("own", other);
    }
    vi.advanceTimersByTime(83_000);
    endRecording(null);
    expect(() => beginRecording("next", { person: "jay", thread: "a" })).toThrow("waits");
    vi.advanceTimersByTime(299_000);
    forgetOldRecording();
    expect(currentRecording()).toEqual({
      id: "own",
      ...owner,
      state: "ended",
      milliseconds: 83_000,
      actions: 1,
    });
    vi.advanceTimersByTime(2000);
    forgetOldRecording();
    expect(currentRecording()).toBeNull();
    beginRecording("cancelled", owner);
    deleteRecording("cancelled", owner);
    expect(currentRecording()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
