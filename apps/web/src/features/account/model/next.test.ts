import { describe, expect, it } from "vite-plus/test";
import { accountPath, safeNext } from "./next.ts";

describe("safeNext", () => {
  it.each(["/", "/workspaces", "/w/1/teammates?show=expired", "/join/1/abc#top"])(
    "keeps %s",
    (next) => {
      expect(safeNext(next)).toBe(next);
    },
  );

  it.each([
    null,
    "",
    "workspaces",
    "https://evil.example",
    "//evil.example",
    String.raw`/\evil.example`,
    String.raw`\\evil.example`,
    "/\t/evil.example",
    "/.//evil.example",
    "/x/..//evil.example",
    "javascript:alert(1)",
  ])("sends %j to the start page", (next) => {
    expect(safeNext(next)).toBe("/");
  });
});

describe("accountPath", () => {
  it("round-trips the destination and address", () => {
    const next = "/w/1/teammates?show=expired";
    const url = new URL(accountPath("/sign-up", next, "a+b@x.example"), "http://app.invalid");
    expect(safeNext(url.searchParams.get("next"))).toBe(next);
    expect(url.searchParams.get("email")).toBe("a+b@x.example");
  });

  it("leaves out the start page", () => {
    expect(accountPath("/sign-in", "/")).toBe("/sign-in");
  });
});
