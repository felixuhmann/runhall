import { expect, it } from "vite-plus/test";
import { addressFrom, linkedPageId } from "./address.ts";

const OTHER = "11111111-1111-4111-8111-111111111111";

it("links to a page only by its whole ID", () => {
  expect(linkedPageId(`page:${OTHER.toUpperCase()}`)).toBe(OTHER);
  expect(linkedPageId("page:../../settings")).toBeUndefined();
  expect(linkedPageId(`page:${OTHER}/edit`)).toBeUndefined();
});

it("completes a typed address and knows when there is none", () => {
  expect(addressFrom(" https://a.test/x ")).toBe("https://a.test/x");
  expect(addressFrom("a.test/x?y#z")).toBe("https://a.test/x?y#z");
  expect(addressFrom("mira@forma.example")).toBe("mailto:mira@forma.example");
  for (const text of [
    "",
    "refunds",
    "two words.test",
    "javascript:alert(1)",
    "/settings",
    "v1.2",
  ]) {
    expect(addressFrom(text)).toBeUndefined();
  }
});
