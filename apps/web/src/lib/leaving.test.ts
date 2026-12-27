import { expect, it } from "vite-plus/test";
import { allOf } from "./leaving.ts";
import type { Draft } from "./leaving.ts";

const draft = (text: string, isSaving: boolean): Draft => ({
  isUnsaved: () => text !== "",
  unsavedText: () => text,
  flush: () => Promise.resolve(isSaving),
  saveLast: () => isSaving,
});

it("lets someone go only once every draft on the screen is saved", async () => {
  const both = allOf([draft("A text", true), draft("A comment", false)]);
  expect(both.isUnsaved()).toBe(true);
  expect(both.unsavedText()).toBe("A text\n\nA comment");
  await expect(both.flush()).resolves.toBe(false);
  expect(both.saveLast()).toBe(false);

  const one = allOf([draft("", true), draft("A text", true)]);
  expect(one.isUnsaved()).toBe(true);
  expect(one.unsavedText()).toBe("A text");
  await expect(one.flush()).resolves.toBe(true);
  expect(one.saveLast()).toBe(true);
  expect(allOf([draft("", true)]).isUnsaved()).toBe(false);
});
