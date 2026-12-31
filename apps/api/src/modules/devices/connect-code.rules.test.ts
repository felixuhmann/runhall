import { expect, it } from "vite-plus/test";
import { hashCode, newCode } from "./connect-code.rules.ts";

it("shows a code of eight letters that cannot be mistaken for one another", () => {
  for (let count = 0; count < 200; count += 1) {
    expect(newCode()).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/u);
  }
});

it("takes a code however someone types it, for its own request only", () => {
  const code = hashCode("one", "K7PM-4XQD");
  expect(hashCode("one", " k7pm 4xqd ")).toBe(code);
  expect(hashCode("one", "K7PM-4XQE")).not.toBe(code);
  expect(hashCode("two", "K7PM-4XQD")).not.toBe(code);
});
