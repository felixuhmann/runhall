import { expect, it } from "vite-plus/test";
import { readIssueKey } from "./issue-contracts.ts";

it("reads the key of an issue here, and none of anything else", () => {
  for (const key of ["FOR-12", "for-12", " For-12 ", "#12"]) {
    expect(readIssueKey(key, "FOR")).toBe(12);
  }
  expect(readIssueKey("Q3-12", "Q3")).toBe(12);
  for (const other of [
    "ENG-12",
    "XFOR-12",
    "Q3-2027",
    "12",
    "FOR-",
    "FOR 12",
    "see FOR-12",
    "FOR-12a",
    "",
  ]) {
    expect(readIssueKey(other, "FOR")).toBeNull();
  }
});
