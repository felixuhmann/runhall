import { randomUUID } from "node:crypto";
import { agentInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { reasonText } from "./learning.schemas.ts";
import { refuse } from "./learning.text.ts";

const skillIds = Array.from({ length: 501 }, () => randomUUID());

it.each([
  [reasonText.safeParse(""), "reason: Say what changed and why. Nothing changed."],
  [
    agentInput.pick({ skillIds: true }).safeParse({ skillIds }),
    "skillIds: Too big: expected array to have <=500 items. Nothing changed.",
  ],
])("ends what is wrong with one full stop", ({ error }, words) => {
  expect(error && refuse(error)).toBe(words);
});
