import { expect, test, vi } from "vite-plus/test";
import {
  beginRecording,
  endRecording,
  fullRecording,
  readRecording,
  record,
  withoutSecrets,
} from "./recording.ts";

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
  beginRecording("test");
  const url = "https://example.test/";
  const target = { role: "input", name: "Verification code" };
  record(url, { kind: "type", target, value: "123456" });
  record(url, { kind: "press", target, key: "1" });
  endRecording();
  expect(readRecording("test", 0).actions).toEqual([{ kind: "type", target, value: null, url }]);
});

const visit = () => record("https://example.test/", { kind: "navigate" });

test("recording stops accepting actions after ten minutes or a thousand actions", () => {
  vi.useFakeTimers();
  try {
    beginRecording("short");
    visit();
    vi.advanceTimersByTime(600_001);
    visit();
    expect(fullRecording()).toBe("short");
    expect(readRecording("short", 0).actions).toHaveLength(1);
    endRecording();
    beginRecording("many");
    for (let count = 0; count < 1001; count += 1) {
      visit();
    }
    expect(fullRecording()).toBe("many");
    expect(readRecording("many", 0).actions).toHaveLength(1000);
  } finally {
    endRecording();
    vi.useRealTimers();
  }
});
