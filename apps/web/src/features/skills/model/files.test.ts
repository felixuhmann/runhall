import { expect, it } from "vite-plus/test";
import { decodeText, encode, encodeText, sizeOf } from "./files.ts";

it("keeps every byte of a file, and knows which are text", () => {
  const long = "Grüße 👋\n".repeat(20_000);
  expect(decodeText(encodeText(long))).toBe(long);
  expect(decodeText(encode(new Uint8Array([0, 1, 255])))).toBeNull();
});

it("counts the bytes and not the letters", () => {
  for (const text of ["", "a", "ab", "abc", "Grüße 👋"]) {
    expect(sizeOf(encodeText(text))).toBe(new TextEncoder().encode(text).length);
  }
});
