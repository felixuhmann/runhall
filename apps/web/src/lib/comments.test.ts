import { describe, expect, it } from "vite-plus/test";
import {
  CommentDrafts,
  mentionAt,
  mentionables,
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

const pickAt = (
  draft: CommentDraft,
  who: Mentionable,
  others: Array<Mentionable>,
  caret = draft.text.length,
) => {
  const start = mentionAt(draft.text, caret)?.start ?? caret;
  const words = wordsFor(who, others);
  const text = `${draft.text.slice(0, start)}${words} ${draft.text.slice(caret)}`;
  const picked = { kind: who.kind, id: who.id, start, words };
  return rewrite(draft, text, { start, end: caret }, start + words.length + 1, picked);
};
/** What the menu does: the words of `who` in place of what was typed at the end. */
const pick = (draft: CommentDraft, who: Mentionable) => pickAt(draft, who, people);
/** Puts `text` in the place of a part of the draft. */
const put = (draft: CommentDraft, start: number, end: number, text: string) =>
  rewrite(
    draft,
    draft.text.slice(0, start) + text + draft.text.slice(end),
    { start, end },
    start + text.length,
  );
const type = (draft: CommentDraft, text: string) =>
  put(draft, draft.text.length, draft.text.length, text);
/** Puts `text` in the place of `old`, as someone who selects that and types. */
const replace = (draft: CommentDraft, old: string, text: string, from = 0) => {
  const start = draft.text.indexOf(old, from);
  expect(start).toBeGreaterThanOrEqual(0);
  return put(draft, start, start + old.length, text);
};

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

  it("becomes one to a company, a contact or a deal too", () => {
    const written = `${start}/sales/companies/${ID}1, ${start}/sales/contacts/${ID}2 and [it](${start}/sales/deals/${ID}3)`;
    const saved = `<company:${ID}1>, <contact:${ID}2> and [it](<deal:${ID}3>)`;
    expect(withLinks(written, here)).toBe(saved);
    expect(withAddresses(saved, "forma", here)).toBe(written);
    expect(withLinks(`${start}/sales/deals`, here)).toBe(`${start}/sales/deals`);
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
    ["cafe\u0301@ana", 9, null],
    ["\u{10400}@ana", 6, null],
    ["❤\uFE0F@ana", 6, { start: 2, query: "ana" }],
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
    // They move with the words around them.
    draft = replace(replace(draft, "Hi", "Good morning"), " and", ",\n");
    expect(toStored(draft)).toBe(`Good morning <person:${anaLee.id}>,\n (<person:${ana.id}> `);
  });

  it("tells two people with one name apart by their email, whatever is left of the text", () => {
    const both = pick(pick(newDraft(), sam), otherSam);
    const [first, second] = ["@Sam Lee (sam@forma.example) ", "@Sam Lee (sam.lee@forma.example) "];
    expect(both.text).toBe(first + second);
    expect(toStored(both)).toBe(`<person:${sam.id}> <person:${otherSam.id}> `);
    expect(toStored(replace(both, first, ""))).toBe(`<person:${otherSam.id}> `);
    // Nothing of a name can go on after the bracket.
    expect(toStored(replace(replace(both, first, ""), " ", "today.", second.length - 1))).toBe(
      `<person:${otherSam.id}>today.`,
    );
  });

  it("names nobody who was not picked or whose name was gone in between", () => {
    const draft = pick(newDraft(), ana);
    expect(toStored(type(draft, "@Sam Lee and @Ana"))).toBe(`<person:${ana.id}> @Sam Lee and @Ana`);
    for (const [old, text] of [
      ["@Ana ", "@Anabel"],
      ["@Ana", "x@Ana"],
      ["@Ana", "Ana"],
    ] as const) {
      const changed = replace(draft, old, text);
      expect(toStored(changed)).toBe(changed.text);
      expect(toStored(replace(changed, changed.text, "@Ana"))).toBe("@Ana");
    }
  });

  it("forgets a mention that was deleted, also when its words stand elsewhere", () => {
    const start = pick(newDraft(), ana);
    for (const rest of [
      "is it right? Contact support@Ana.example",
      "see https://forma.example/@Ana",
      "is support@Ana.example",
      "@Ana",
    ]) {
      const written = type(start, rest);
      expect(toStored(written)).toBe(`<person:${ana.id}> ${rest}`);
      const left = rest.slice(Math.max(0, rest.lastIndexOf("@Ana")));
      const deleted = replace(written, written.text.slice(0, -left.length), "");
      expect(toStored(deleted)).toBe(left);
      // Without what follows, the mention is still one.
      expect(toStored(replace(written, ` ${rest}`, ""))).toBe(`<person:${ana.id}>`);
    }
    // Nothing that belongs to a word may stand before it.
    expect(toStored(put(start, 0, 0, "support"))).toBe("support@Ana ");
  });

  it("names only the last of two that were picked in one place", () => {
    // Back to the end of the first name, and another one from the menu.
    const changed = pickAt(pick(newDraft(), ana), anaLee, people, "@Ana".length);
    expect(changed.text).toBe("@Ana Lee  ");
    expect(toStored(changed)).toBe(`<person:${anaLee.id}>  `);
  });

  it("names nobody in what was replaced, also when the new words begin or end like it", () => {
    const both = pick(type(pick(newDraft(), ana), "and @"), sam);
    for (const text of ["@Ana.example is old", "@Ana", "Ask @Sam Lee (sam@forma.example) "]) {
      expect(toStored(put(both, 0, both.text.length, text))).toBe(text);
    }
  });

  it("names nobody behind or before a letter of two characters", () => {
    const start = pick(newDraft(), ana);
    for (const letter of ["e\u0301", "\u{10400}"]) {
      expect(toStored(put(start, 0, 0, letter))).toBe(`${letter}@Ana `);
      expect(toStored(put(start, 4, 4, letter))).toBe(`@Ana${letter} `);
    }
    expect(toStored(put(start, 4, 4, "\u0301"))).toBe("@Ana\u0301 ");
    expect(toStored(put(start, 0, 0, "❤\uFE0F"))).toBe(`❤\uFE0F<person:${ana.id}> `);
  });

  it("is another one as soon as its words change", () => {
    const draft = pick(newDraft(), ana);
    const ids = [draft, type(draft, "!"), replace(draft, "@Ana", "Other"), type(draft, "")].map(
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

/** The same numbers in every run. */
function dice(seed: number) {
  let last = seed;
  return <Item>(list: ReadonlyArray<Item>) => {
    last = (last * 48_271) % 2_147_483_647;
    return list[last % list.length]!;
  };
}

/** Whether `words` stand at `start` as whole characters with no letter beside them, as a reader sees it. */
function standsAlone(text: string, start: number, words: string) {
  const end = start + words.length;
  const seen = [...new Intl.Segmenter("en").segment(text)];
  const places = [...seen.map(({ index }) => index), text.length];
  const isWord = (at: number) => /^[\p{L}\p{N}_]/u.test(seen[at]?.segment ?? "");
  const [first, next] = [places.indexOf(start), places.indexOf(end)];
  return first !== -1 && next !== -1 && !isWord(first - 1) && !(isWord(next - 1) && isWord(next));
}

it("keeps a mention through thousands of changes only while nobody touches it", () => {
  const roll = dice(20_261_228);
  const everyone = [...people, person("5", "Jose\u0301", "jose@forma.example")];
  const written = [
    "",
    " ",
    "x",
    ".",
    "@",
    "@a",
    " @sam",
    "e\u0301",
    "\u0301",
    "\u{10400}",
    "❤\uFE0F",
  ];
  const pasted = ["@Ana", "@Ana.example ", " @Ana Lee", "@Jose\u0301 ", "support@Ana"];
  let draft = newDraft();
  /** Whose each character is: the mention it was picked with, or nobody’s. */
  let owners: Array<CommentDraft["mentions"][number] | null> = [];
  let survived = 0;
  for (let step = 1; step <= 5000; step += 1) {
    const { text, mentions } = draft;
    // Nobody can stand between the two halves of a character.
    const places = [0];
    for (const character of text) {
      places.push(places.at(-1)! + character.length);
    }
    const edges = mentions.flatMap(({ start, words }) => [start, start + words.length]);
    const place = () => roll([places, edges.length > 0 ? edges : places].map(roll));
    const [caret, other] = [place(), place()];
    const typed = mentionAt(text, caret);
    let selected = { start: caret, end: caret };
    let { start, end } = selected;
    let words = roll([written, pasted].map(roll));
    let picked: CommentDraft["mentions"][number] | undefined;
    const action =
      text.length > 90 ? "replace" : roll(["type", "replace", "delete", "pick", "pick", "pick"]);
    if (action === "replace") {
      [start, end] = [Math.min(caret, other), Math.max(caret, other)];
      selected = { start, end };
    } else if (action === "delete") {
      // Backspace or Delete, with nothing selected.
      const at = places.indexOf(caret);
      [start, end] = roll([
        [places[at - 1] ?? 0, caret],
        [caret, places[at + 1] ?? caret],
      ] as const);
      words = "";
    } else if (action === "pick" && typed) {
      const who = roll(everyone);
      picked = { kind: who.kind, id: who.id, start: typed.start, words: wordsFor(who, everyone) };
      start = typed.start;
      selected = { start, end };
      words = `${picked.words} `;
    }
    // The box says nothing when its text stays the same.
    if (words === text.slice(start, end)) {
      continue;
    }
    const changed = text.slice(0, start) + words + text.slice(end);
    draft = rewrite(draft, changed, selected, start + words.length, picked);

    const [first, last] = [start, start + (picked?.words.length ?? 0)];
    owners = [
      ...owners.slice(0, start),
      ...Array.from(words.split(""), () => null),
      ...owners.slice(end),
    ].map((owner, at) => (picked && at >= first && at < last ? picked : owner));
    const expected: CommentDraft["mentions"] = [];
    for (const mention of new Set(owners)) {
      const at = owners.indexOf(mention);
      const length = mention?.words.length ?? 0;
      if (
        mention &&
        owners.slice(at, at + length).every((owner) => owner === mention) &&
        standsAlone(draft.text, at, mention.words)
      ) {
        expected.push({ ...mention, start: at });
      } else {
        owners = owners.map((owner) => (owner === mention ? null : owner));
      }
    }
    expect(
      draft.mentions.toSorted((one, other) => one.start - other.start),
      `change ${step}, from ${JSON.stringify(text)} to ${JSON.stringify(draft.text)}`,
    ).toEqual(expected);
    survived += expected.length;
  }
  expect(survived).toBeGreaterThan(1000);
});

const member = (digit: string, name: string) => ({
  userId: ID + digit,
  name,
  email: `${name.toLowerCase()}@forma.example`,
  role: "member" as const,
  joinedAt: "2026-12-28T08:00:00.000Z",
});
const agent = (digit: string, name: string, kind: "public" | "private" = "public") => ({
  id: ID + digit,
  name,
  face: "🦊",
  access: kind === "public" ? { kind, reads: [], edits: [] } : { kind },
  canEdit: true,
  canUse: true,
  isNewer: false,
});

describe("agents beside people", () => {
  const [red, blue, own] = [
    agent("6", "Robin"),
    agent("7", "Robin"),
    agent("8", "Robin", "private"),
  ];
  const everyone = mentionables([member("1", "Ana"), member("9", "Robin")], [red, blue, own]);
  const [, , first, second] = everyone;

  it("have a number when another one has the same name and note", () => {
    expect(everyone.map((one) => wordsFor(one, everyone))).toEqual([
      "@Ana",
      "@Robin (robin@forma.example)",
      "@Robin (For everyone, 1)",
      "@Robin (For everyone, 2)",
      "@Robin (Only me)",
    ]);
    const without = mentionables([member("1", "Ana")], [blue, { ...red, canUse: false }]);
    expect(without.map((one) => wordsFor(one, without))).toEqual(["@Ana", "@Robin"]);
  });

  it("keep who was picked while others go, and when the comment comes back", () => {
    const both = pickAt(type(pickAt(newDraft(), first!, everyone), "and @"), second!, everyone);
    expect(toStored(both)).toBe(`<agent:${red.id}> and <agent:${blue.id}> `);
    expect(toStored(replace(both, "@Robin (For everyone, 1) ", ""))).toBe(
      `and <agent:${blue.id}> `,
    );
    expect(toStored(replace(both, "@Robin (For everyone, 2) ", ""))).toBe(`<agent:${red.id}> and `);
    const saved = {
      body: toStored(both),
      mentions: [red, blue].map(({ id, name }) => ({ kind: "agent" as const, id, name })),
    };
    // Also once nobody can tell them apart, because both are deleted.
    for (const known of [everyone, []]) {
      const typed = { ...newDraft(), ...toTyped(saved, known) };
      expect(toStored(type(typed, "Thank you."))).toBe(`${saved.body}Thank you.`);
    }
    expect(toTyped(saved, []).text).toBe("@Robin and @Robin ");
  });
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
