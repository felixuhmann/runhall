import { describe, expect, it } from "vite-plus/test";
import {
  CommentDrafts,
  mentionAt,
  newDraft,
  offered,
  rewrite,
  toStored,
  toTyped,
  withAddresses,
  withLinks,
  wordsFor,
} from "./comments.ts";
import type { CommentDraft, Mentionable } from "./comments.ts";

const ID = "0198f0aa-0000-7000-8000-00000000000";
const person = (digit: string, name: string, note: string): Mentionable => ({
  kind: "person",
  id: ID + digit,
  name,
  note,
});
const ana = person("1", "Ana", "ana@forma.example");
const anaLee = person("2", "Ana Lee", "ana.lee@forma.example");
const sam = person("3", "Sam Lee", "sam@forma.example");
const otherSam = person("4", "Sam Lee", "sam.lee@forma.example");
const people = [ana, anaLee, sam, otherSam];

const mention = ({ kind, id, ...who }: Mentionable) => ({
  kind,
  id,
  words: wordsFor({ kind, id, ...who }, people),
});
/** What the menu does: the words of `who` in place of what was typed at the end. */
const pick = (draft: CommentDraft, who: Mentionable) => {
  const { start } = mentionAt(draft.text, draft.text.length) ?? { start: draft.text.length };
  const { words } = mention(who);
  return rewrite(draft, `${draft.text.slice(0, start)}${words} `, mention(who));
};
const type = (draft: CommentDraft, text: string) => rewrite(draft, draft.text + text);

describe("an address in a comment", () => {
  const here = { origin: "https://run.example", pathname: "/w/forma/issues/3" };
  const start = "https://run.example/w/forma";

  it("becomes a link that follows the title, and an address again for its author", () => {
    const written = `See ${start}/issues/12, (${start}/brain/${ID}1). [Plan](${start}/issues/7)!`;
    const saved = `See <issue:12>, (<page:${ID}1>). [Plan](<issue:7>)!`;
    expect(withLinks(written, here)).toBe(saved);
    expect(withAddresses(saved, "forma", here)).toBe(written);
    expect(withLinks(`${start}/issues/12?view=all\n${start}/issues/9/`, here)).toBe(
      "<issue:12>\n<issue:9>",
    );
  });

  it("stays behind the words that someone gave it", () => {
    const written = `[the bug](${start}/issues/12), [plan](${start}/brain/${ID}1) and ![x](${start}/issues/9)`;
    const saved = `[the bug](<issue:12>), [plan](<page:${ID}1>) and ![x](<issue:9>)`;
    expect(withLinks(written, here)).toBe(saved);
    expect(withAddresses(saved, "forma", here)).toBe(written);
  });

  it("stays as it is when it leads elsewhere or stands in code", () => {
    for (const text of [
      `\`${start}/issues/12\``,
      `Run \`curl ${start}/issues/12 -o a\` now`,
      `\`\`\`sh\ncurl ${start}/issues/12\n\`\`\``,
      `<${start}/issues/12>`,
      `${start}/issues`,
      `${start}/issues/12x`,
      "https://run.example/w/other/issues/12",
      "https://other.example/w/forma/issues/12",
      "issue 12 <issue:x>",
    ]) {
      expect(withLinks(text, here)).toBe(text);
    }
    expect(withAddresses("<issue:x> <person:1>", "forma", here)).toBe("<issue:x> <person:1>");
    const saved = "Type `<issue:12>` for <issue:12>.\n\n```\n<issue:7>\n```";
    const typed = `Type \`<issue:12>\` for ${start}/issues/12.\n\n\`\`\`\n<issue:7>\n\`\`\``;
    expect(withAddresses(saved, "forma", here)).toBe(typed);
    expect(withLinks(typed, here)).toBe(saved);
  });
});

describe("a name after @", () => {
  it.each([
    ["@", 1, { start: 0, query: "" }],
    ["Ask @sa", 7, { start: 4, query: "sa" }],
    ["Ask @Sam L", 10, { start: 4, query: "Sam L" }],
    ["(@ana now", 5, { start: 1, query: "ana" }],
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
  it("names whoever was picked, also when one name begins another", () => {
    let draft = pick(type(newDraft(), "Hi @a"), anaLee);
    draft = pick(type(draft, "and (@"), ana);
    expect(draft.text).toBe("Hi @Ana Lee and (@Ana ");
    expect(toStored(draft)).toBe(`Hi <person:${anaLee.id}> and (<person:${ana.id}> `);
    // Its author moves the names around.
    expect(toStored(rewrite(draft, "@Ana, then @Ana Lee."))).toBe(
      `<person:${ana.id}>, then <person:${anaLee.id}>.`,
    );
  });

  it("tells two people with one name apart by their email, whatever is left of the text", () => {
    const both = pick(pick(newDraft(), sam), otherSam);
    const [first, second] = ["@Sam Lee (sam@forma.example) ", "@Sam Lee (sam.lee@forma.example) "];
    expect(both.text).toBe(first + second);
    expect(toStored(both)).toBe(`<person:${sam.id}> <person:${otherSam.id}> `);
    expect(toStored(rewrite(both, second))).toBe(`<person:${otherSam.id}> `);
    expect(toStored(rewrite(both, "Ask @Sam Lee"))).toBe("Ask @Sam Lee");
    // Nothing of a name can go on after the bracket.
    expect(toStored(rewrite(both, second.trim() + "today."))).toBe(`<person:${otherSam.id}>today.`);
  });

  it("names nobody who was not picked or whose name was gone in between", () => {
    const draft = pick(newDraft(), ana);
    expect(toStored(type(draft, "@Sam Lee"))).toBe(`<person:${ana.id}> @Sam Lee`);
    const changed = rewrite(draft, "@Anabel");
    expect(toStored(changed)).toBe("@Anabel");
    expect(toStored(rewrite(changed, "@Ana"))).toBe("@Ana");
  });

  it("is another one as soon as its words change", () => {
    const draft = pick(newDraft(), ana);
    const ids = [draft, type(draft, "!"), rewrite(draft, "Other"), rewrite(draft, "")].map(
      ({ id }) => id,
    );
    expect(new Set(ids).size).toBe(4);
  });

  it("comes back as it was written, with the names people have now", () => {
    const body = `<person:${sam.id}>, ask <person:${ana.id}> or <person:${ID}5>.`;
    const mentions = [sam, { ...ana, name: "Anna" }, person("5", "Sam Lee", "")];
    // Someone who left stands in no list with an email.
    const typed = toTyped({ body, mentions }, [{ ...ana, name: "Anna" }, sam]);
    expect(typed.text).toBe("@Sam Lee (sam@forma.example), ask @Anna or @Sam Lee.");
    expect(toStored(typed)).toBe(body);
  });
});

it("names agents beside people, and tells one from a person with the same name", () => {
  const cleo = { kind: "agent" as const, id: ID + "6", name: "Cleo", note: "For everyone" };
  const namesake = person("7", "Cleo", "cleo@forma.example");
  const words = wordsFor(cleo, [cleo, namesake]);
  expect(words).toBe("@Cleo (For everyone)");
  const written = rewrite(newDraft(), `${words}, ask @Cleo`, {
    kind: "agent",
    id: cleo.id,
    words,
  });
  expect(toStored(written)).toBe(`<agent:${cleo.id}>, ask @Cleo`);
  expect(toTyped({ body: toStored(written), mentions: [cleo] }, []).text).toBe("@Cleo, ask @Cleo");
});

const draft = (text: string) => ({ ...newDraft(), text });

it("tells once that there are words to lose, and once that there are none", async () => {
  const heard: Array<boolean> = [];
  const { all, set } = new CommentDrafts((isUnsaved) => heard.push(isUnsaved));
  set("new", draft("One"));
  set("reply", draft("Two"));
  expect(all.unsavedText()).toBe("One\n\nTwo");
  await expect(all.flush()).resolves.toBe(false);
  set("new", null);
  expect(all.isUnsaved()).toBe(true);
  set("reply", null);
  set("reply", null);
  expect(heard).toEqual([true, false]);
  await expect(all.flush()).resolves.toBe(true);
});
