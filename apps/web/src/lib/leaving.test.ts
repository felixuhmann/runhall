import { afterEach, expect, it, vi } from "vite-plus/test";
import {
  NOWHERE,
  askToClose,
  askToLeave,
  dropGuard,
  guardDraft,
  formDraft,
  isSavingIn,
  isUnsaved,
  isUnsavedOn,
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
/** A guard and a dialog of the same name. */
const inDialog = { ...NOWHERE, dialogs: ["dialog"] };
const on = (...records: Array<string>) => ({ ...NOWHERE, records });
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
  guardDraft("comment", draft("A comment"), NOWHERE);
  guardDraft("text", text, NOWHERE);
  guardDraft("dialog", draft(""), inDialog);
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

  guardDraft("comment", draft(""), NOWHERE);
  askToLeave(leave, stay);
  await answered();
  expect(asking()).toBeUndefined();
  expect(leave).toHaveBeenCalledTimes(2);
  expect(saveLast()).toBe(true);
});

it("asks about nothing but its own words when a dialog closes", async () => {
  const close = vi.fn();
  guardDraft("comment", draft("A comment"), NOWHERE);
  guardDraft("dialog", draft(""), inDialog);
  askToClose("dialog", close);
  await answered();
  expect(close).toHaveBeenCalledOnce();
  guardDraft("dialog", draft("A title"), inDialog);
  askToClose("dialog", close);
  await answered();
  expect(asking()).toBe("dialog");
  expect(close).toHaveBeenCalledOnce();
});

it("counts the words of a dialog inside another one for both", async () => {
  const close = vi.fn();
  const inBoth = { ...NOWHERE, dialogs: ["dialog", "inner"] };
  guardDraft("dialog", draft(""), inDialog);
  guardDraft("comment", draft("A key"), inBoth);
  askToClose("dialog", close);
  await answered();
  // The one in front shows the question.
  expect(asking()).toBe("comment");
  questionFor("comment")?.stay();
  expect(close).not.toHaveBeenCalled();
  guardDraft("comment", draft(""), inBoth);
  guardDraft("dialog", draft("A title"), inDialog);
  askToClose("inner", close);
  await answered();
  expect(close).toHaveBeenCalledOnce();
});

it("keeps the place of a draft that comes later, and the question when a dialog goes", async () => {
  guardDraft("text", undefined, NOWHERE);
  guardDraft("dialog", draft(""), inDialog);
  guardDraft("text", draft("A text"), NOWHERE);
  askToLeave(vi.fn());
  await answered();
  expect(asking()).toBe("dialog");
  dropGuard("dialog");
  expect(asking()).toBe("text");
  dropGuard("text");
  expect(asking()).toBeUndefined();
  guardDraft("text", draft("A text"), NOWHERE);
  expect(asking()).toBeUndefined();
});

it("stays when a form is sent while the text behind it saves", async () => {
  const [leave, stay] = [vi.fn(), vi.fn()];
  const form = formDraft();
  form.set(true, "An issue");
  guardDraft("text", draft(""), NOWHERE);
  guardDraft("dialog", form, inDialog);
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
  guardDraft("comment", draft(""), NOWHERE);
  guardDraft("dialog", form, inDialog);
  expect(isSavingIn("dialog")).toBe(true);
  askToClose("dialog", leave);
  askToLeave(leave, stay);
  await answered();
  expect(asking()).toBeUndefined();
  expect([leave.mock.calls, stay.mock.calls]).toEqual([[], [[]]]);

  form.setSaving(false);
  expect(isSavingIn("dialog")).toBe(false);
  askToClose("dialog", leave);
  await answered();
  expect(asking()).toBe("dialog");
  expect(leave).not.toHaveBeenCalled();
});

it("tells the drafts on a record from those that stand elsewhere", () => {
  guardDraft("text", draft(""), on("page"));
  guardDraft("dialog", draft("A company"), inDialog);
  expect([isUnsaved(), isUnsavedOn("page")]).toEqual([true, false]);
  guardDraft("comment", draft("A comment"), on("issue"));
  expect([isUnsavedOn("page"), isUnsavedOn("issue")]).toEqual([false, true]);
  guardDraft("text", draft("A text"), on("agent", "page"));
  expect([isUnsavedOn("page"), isUnsavedOn("agent")]).toEqual([true, true]);
  dropGuard("text");
  expect(isUnsavedOn("page")).toBe(false);
  guardDraft("dialog", draft("A name"), { ...on("page"), dialogs: ["dialog"] });
  expect(isUnsavedOn("page")).toBe(true);
});

it("asks for a dialog also when a record behind it came back later", async () => {
  const [close, leave] = [vi.fn(), vi.fn()];
  guardDraft("dialog", draft("A company"), inDialog);
  guardDraft("comment", draft(""), on("company"));
  askToClose("dialog", close);
  await answered();
  expect(asking()).toBe("dialog");
  questionFor("dialog")?.stay();
  askToLeave(leave);
  await answered();
  expect(asking()).toBe("dialog");
  // The question about a dialog goes with it, and nobody else shows it.
  askToClose("dialog", close);
  await answered();
  dropGuard("dialog");
  expect(asking()).toBeUndefined();
  expect([close.mock.calls, leave.mock.calls]).toEqual([[], []]);
});
