import { describe, expect, it } from "vite-plus/test";
import { CommentDrafts, mentionAt, offered, toStored, toTyped, withPick } from "./comments.ts";

const ID = "0198f0aa-0000-7000-8000-00000000000";
const ana = { userId: ID + "1", name: "Ana" };
const anaLee = { userId: ID + "2", name: "Ana Lee" };
const sam = { userId: ID + "3", name: "Sam Lee" };
const otherSam = { userId: ID + "4", name: "Sam Lee" };
const people = [ana, anaLee, sam, otherSam];

/** Types `letters` after an @ at the end of the text and picks someone. */
const pickIn = (draft: { text: string; picks: Array<typeof ana> }, at: number, who: typeof ana) => {
  const typed = mentionAt(draft.text, at);
  if (!typed) {
    throw new Error("Nobody is offered here");
  }
  return withPick(draft, typed, who);
};

describe("a name after @", () => {
  it.each([
    ["@", 1, { start: 0, letters: "" }],
    ["Ask @sa", 7, { start: 4, letters: "sa" }],
    ["Ask @Sam L", 10, { start: 4, letters: "Sam L" }],
    ["(@ana now", 5, { start: 1, letters: "ana" }],
    ["ana@forma", 9, null],
    ["At @ noon", 5, null],
    ["@ana\nnow", 8, null],
    ["@ana", 0, null],
    ["no", 2, null],
  ])("in “%s”", (text, caret, typed) => {
    expect(mentionAt(text, caret)).toEqual(typed);
  });

  it("offers whoever has these letters, and nobody once it is only words", () => {
    expect(offered("LEE", people)).toEqual([anaLee, sam, otherSam]);
    expect(offered("xy", people)).toEqual([]);
    expect(offered("Ana is", people)).toBeNull();
  });
});

describe("a comment", () => {
  it("names whoever was picked, also when one name begins another or two are the same", () => {
    let draft = pickIn({ text: "Hi @s", picks: [] }, 5, otherSam);
    expect(draft).toMatchObject({ text: "Hi @Sam Lee ", caret: 12 });
    draft = pickIn({ ...draft, text: "@a and " + draft.text }, 2, anaLee);
    draft = pickIn({ ...draft, text: "@s, " + draft.text }, 2, sam);
    draft = pickIn({ ...draft, text: draft.text + "or @a" }, draft.text.length + 5, ana);
    expect(draft.text).toBe("@Sam Lee , @Ana Lee and Hi @Sam Lee or @Ana ");
    expect(toStored(draft)).toBe(
      `<person:${sam.userId}> , <person:${anaLee.userId}> and Hi <person:${otherSam.userId}> or <person:${ana.userId}> `,
    );
  });

  it("names the right ones after their author moved the names around", () => {
    const text = "@Ana Lee, then @Ana.";
    expect(toStored({ text, picks: [ana, anaLee] })).toBe(
      `<person:${anaLee.userId}>, then <person:${ana.userId}>.`,
    );
  });

  it("names nobody who was not picked or whose name was changed", () => {
    const draft = pickIn({ text: "@a", picks: [] }, 2, ana);
    expect(toStored({ ...draft, text: "@Anabel and @Sam Lee" })).toBe("@Anabel and @Sam Lee");
    expect(toStored({ ...draft, text: "@Ana and @Ana" })).toBe(`<person:${ana.userId}> and @Ana`);
  });

  it("comes back as it was written, with the names people have now", () => {
    const body = `<person:${sam.userId}>, ask <person:${ana.userId}> or <person:${otherSam.userId}>.`;
    const typed = toTyped(body, [{ ...ana, name: "Anna" }, sam, otherSam]);
    expect(typed.text).toBe("@Sam Lee, ask @Anna or @Sam Lee.");
    expect(toStored(typed)).toBe(body);
  });
});

const draft = (text: string) => ({ id: ID + "9", text, picks: [] });

it("tells once that there are words to lose, and once that there are none", () => {
  const heard: Array<boolean> = [];
  const drafts = new CommentDrafts((isUnsaved) => heard.push(isUnsaved));
  drafts.set("new", draft("One"));
  drafts.set("reply", draft("Two"));
  expect(drafts.unsavedText()).toBe("One\n\nTwo");
  drafts.set("new", null);
  expect(drafts.isUnsaved()).toBe(true);
  drafts.set("reply", null);
  drafts.set("reply", null);
  expect(heard).toEqual([true, false]);
});
