import { expect, it } from "vite-plus/test";
import { formatDay } from "./time.ts";

it("names the year of a day only when it is another one", () => {
  const now = new Date(2027, 5, 1);
  expect(formatDay("2027-01-05", false, now)).toBe("5 Jan");
  expect(formatDay("2027-01-05", true, now)).toBe("5 January");
  expect(formatDay("2028-01-05", true, now)).toBe("5 Jan 2028");
});
