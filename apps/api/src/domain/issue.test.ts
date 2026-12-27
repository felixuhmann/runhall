import { expect, it } from "vite-plus/test";
import { prefixFor } from "./issue.ts";

it.each([
  ["Forma", "FOR"],
  ["3 Ox", "OX"],
  ["Ö & Co", "CO"],
  ["北京", "ISS"],
  ["A1", "ISS"],
])("numbers the issues of %s with %s", (name, prefix) => {
  expect(prefixFor(name)).toBe(prefix);
});
