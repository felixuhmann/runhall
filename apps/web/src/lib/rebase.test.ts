import { expect, it } from "vite-plus/test";
import { rebase } from "./rebase.ts";

const seen = { name: "Beta", day: "2027-01-10", note: null as string | null };

it("keeps what someone typed, and takes the rest from the newer version", () => {
  const typed = { ...seen, name: "Beta two" };
  const now = { name: "Launch", day: "2027-02-01", note: "Moved" };
  expect(rebase(typed, seen, now)).toEqual({ name: "Beta two", day: "2027-02-01", note: "Moved" });
});

it("follows what someone typed and put back", () => {
  expect(rebase({ ...seen }, seen, { ...seen, name: "Launch" }).name).toBe("Launch");
});

it("keeps a box that someone emptied", () => {
  const now = { ...seen, name: "Launch" };
  expect(rebase({ ...seen, name: "" }, seen, now).name).toBe("");
});

it("answers only for what the versions have", () => {
  const typed = { ...seen, name: "Beta two", isTouched: true };
  expect(rebase(typed, seen, seen)).toEqual({ ...seen, name: "Beta two" });
});
