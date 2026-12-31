import { afterEach, expect, it, vi } from "vite-plus/test";
import {
  askToClose,
  askToLeave,
  dropGuard,
  guardDraft,
  formDraft,
  isSavingInFront,
  isUnsaved,
  isUnsavedIn,
  questionFor,
  saveLast,
  unsavedText,
} from "./leaving.ts";

const draft = (text: string, savesItself = false) => ({
  isUnsaved: () => text !== "",
  unsavedText: () => text,
  flush: vi.fn(() => Promise.resolve(savesItself || text === "")),
  saveLast: () => savesItself || text === "",
  isSaving: () => false,
});
const guards = ["comment", "text", "dialog"];
const asking = () => guards.find((guard) => questionFor(guard));
const answered = () =>
  new Promise((resolve) => {
    setTimeout(resolve);
  });

afterEach(() => {
  for (const guard of guards) {
    dropGuard(guard);
  }
});

it("lets someone go only once every draft on the screen is saved", async () => {
  const text = draft("A text", true);
  guardDraft("comment", draft("A comment"));
  guardDraft("text", text);
  guardDraft("dialog", draft(""));
  expect(isUnsaved()).toBe(true);
  expect(unsavedText()).toBe("A comment\n\nA text");
  expect(saveLast()).toBe(false);

  const [leave, stay] = [vi.fn(), vi.fn()];
  askToLeave(leave, stay);
  await answered();
  expect(text.flush).toHaveBeenCalledOnce();
  // The dialog in front shows the question, also about what is behind it.
  expect(asking()).toBe("dialog");
  questionFor("dialog")?.stay();
  expect(asking()).toBeUndefined();
  expect([leave.mock.calls, stay.mock.calls]).toEqual([[], [[]]]);

  askToLeave(leave, stay);
  await answered();
  questionFor("dialog")?.leave();
  expect(asking()).toBeUndefined();
  expect(leave).toHaveBeenCalledOnce();

  guardDraft("comment", draft(""));
  askToLeave(leave, stay);
  await answered();
  expect(asking()).toBeUndefined();
  expect(leave).toHaveBeenCalledTimes(2);
  expect(saveLast()).toBe(true);
});

it("asks about nothing but its own words when a dialog closes", async () => {
  const close = vi.fn();
  guardDraft("comment", draft("A comment"));
  guardDraft("dialog", draft(""));
  askToClose(close);
  await answered();
  expect(close).toHaveBeenCalledOnce();
  guardDraft("dialog", draft("A title"));
  askToClose(close);
  await answered();
  expect(asking()).toBe("dialog");
  expect(close).toHaveBeenCalledOnce();
});

it("keeps the place of a draft that comes later, and the question when a dialog goes", async () => {
  guardDraft("text", undefined);
  guardDraft("dialog", draft(""));
  guardDraft("text", draft("A text"));
  askToLeave(vi.fn());
  await answered();
  expect(asking()).toBe("dialog");
  dropGuard("dialog");
  expect(asking()).toBe("text");
  dropGuard("text");
  expect(asking()).toBeUndefined();
  guardDraft("text", draft("A text"));
  expect(asking()).toBeUndefined();
});

it("stays when a form is sent while the text behind it saves", async () => {
  const [leave, stay] = [vi.fn(), vi.fn()];
  const form = formDraft();
  form.set(true, "An issue");
  guardDraft("text", draft(""));
  guardDraft("dialog", form);
  askToLeave(leave, stay);
  form.setSaving(true);
  await answered();
  expect(asking()).toBeUndefined();
  expect([leave.mock.calls, stay.mock.calls]).toEqual([[], [[]]]);
});

it("stays without a question while a form is on its way", async () => {
  const [leave, stay] = [vi.fn(), vi.fn()];
  const form = formDraft();
  form.set(true, "An update");
  form.setSaving(true);
  guardDraft("comment", draft(""));
  guardDraft("dialog", form);
  expect(isSavingInFront()).toBe(true);
  askToClose(leave);
  askToLeave(leave, stay);
  await answered();
  expect(asking()).toBeUndefined();
  expect([leave.mock.calls, stay.mock.calls]).toEqual([[], [[]]]);

  form.setSaving(false);
  expect(isSavingInFront()).toBe(false);
  askToClose(leave);
  await answered();
  expect(asking()).toBe("dialog");
  expect(leave).not.toHaveBeenCalled();
});

it("tells the drafts of a record from those that stand elsewhere", () => {
  guardDraft("text", draft(""), "page");
  guardDraft("dialog", draft("A company"));
  expect([isUnsaved(), isUnsavedIn("page")]).toEqual([true, false]);
  guardDraft("comment", draft("A comment"), "issue");
  expect([isUnsavedIn("page"), isUnsavedIn("issue")]).toEqual([false, true]);
  guardDraft("text", draft("A text"), "page");
  expect(isUnsavedIn("page")).toBe(true);
  dropGuard("text");
  expect(isUnsavedIn("page")).toBe(false);
});
