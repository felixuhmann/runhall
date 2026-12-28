import { describe, expect, it } from "vite-plus/test";
import { macCallOf, masked, maskedDraft, SHOWN_BYTES, shownText } from "./mask.ts";

const PEM = "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\nQmFz\n-----END RSA PRIVATE KEY-----";

describe("what signs someone in", () => {
  it.each([
    [`before ${PEM} after`, "before [masked] after"],
    // The rest of a file that was cut.
    ["-----BEGIN PRIVATE KEY-----\nMIIEow", "[masked]"],
    ["sk-ant-api03-abcdefghijklmnop", "[masked]"],
    ["ghp_abcdefghijklmnopqrst", "[masked]"],
    ["xoxb-1234567890-abc", "[masked]"],
    ["AKIAIOSFODNN7EXAMPLE", "[masked]"],
    ["eyJhbGciOiJI.eyJzdWIiOiIx.abc-def", "[masked]"],
    ["Authorization: Bearer abcdefghijklmnopqrst", "Authorization: Bearer [masked]"],
    ["postgres://mira:secret99@db/x", "postgres://mira:[masked]@db/x"],
    ["DB_PASSWORD=hunter2000", "DB_PASSWORD=[masked]"],
    ['{"apiKey": "abcd1234"}', '{"apiKey": "[masked]"}'],
    [String.raw`{\"token\":\"abcd1234\"}`, String.raw`{\"token\":\"[masked]\"}`],
  ])("is left out of %j", (text, left) => {
    expect(masked(text)).toBe(left);
    expect(masked(left)).toBe(left);
  });

  it("leaves ordinary text alone", () => {
    const text = "The token of the task is skipped: https://example.com:8080/a@b, sk-12.";
    expect(masked(text)).toBe(text);
  });

  it("waits with the end of a draft until it is clear", () => {
    expect(maskedDraft("The key is sk-ant-api")).toBe("The key is ");
    expect(maskedDraft("Look:\n-----BEGIN RSA PRIVATE KEY-----\nMIIEow QmFz")).toBe("Look:\n");
    expect(maskedDraft(`Look: ${PEM} and more`)).toBe("Look: [masked] and ");
  });
});

const sha = (input: Parameters<typeof macCallOf>[1]) => macCallOf("Bash", input, "macos").sha;

describe("a call as Runhall may see it", () => {
  it("is the same for equal inputs in another order, and not for others", () => {
    expect(sha({ a: 1, b: { c: 2, d: 3 } })).toBe(sha({ b: { d: 3, c: 2 }, a: 1 }));
    expect(sha({ a: "password=one1" })).not.toBe(sha({ a: "password=two2" }));
    expect(sha({ a: [1, 2] })).not.toBe(sha({ a: [2, 1] }));
  });

  it("says what is hidden, and stays below its limit over all fields", () => {
    const long = "ü".repeat(SHOWN_BYTES);
    const call = macCallOf("X", { token: "abc", one: long, two: long }, "linux");
    expect(call).toMatchObject({ isMasked: true, isCut: true, input: { token: "[masked]" } });
    expect(Buffer.byteLength(JSON.stringify(call.input))).toBeLessThan(SHOWN_BYTES + 200);
    expect(JSON.stringify(call.input)).not.toContain("\uFFFD");
    expect(macCallOf("X", { command: "ls" }, "linux")).toMatchObject({
      isMasked: false,
      isCut: false,
    });
  });

  it("has a result without a cut character or one that the database refuses", () => {
    expect(shownText("a\0b")).toBe("ab");
    expect(shownText("x" + "ü".repeat(SHOWN_BYTES))).toMatch(/^xü+\n\[Cut here\./u);
  });
});
