import { expect, it } from "vite-plus/test";
import { checked, without } from "./details.ts";

const saved = { name: "Forma", timeZone: "Europe/Vienna", issuePrefix: "FOR" };

it("keeps only what is written and not known", () => {
  expect(without({ name: "Forma", issuePrefix: "NEW" }, saved)).toEqual({ issuePrefix: "NEW" });
  expect(without({ name: "Forma" }, saved)).toEqual({});
});

it("gives back the same object when nothing is known", () => {
  const written = { name: "Forma Studio" };
  expect(without(written, saved)).toBe(written);
});

it("gives what to send, trimmed, when nothing is wrong", () => {
  expect(checked({ ...saved, name: " Forma " })).toEqual({
    input: saved,
    problems: {},
    firstWrong: undefined,
  });
});

it("says what is wrong with each field, and which comes first in the form", () => {
  const { input, problems, firstWrong } = checked({ ...saved, name: "", issuePrefix: "1" });
  expect(input).toBeUndefined();
  expect(problems.name).toBeTruthy();
  expect(problems.timeZone).toBeUndefined();
  expect(problems.issuePrefix).toBe("Use 2 to 5 capital letters or digits, a letter first.");
  expect(firstWrong).toBe("name");
});
