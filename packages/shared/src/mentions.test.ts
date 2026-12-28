import { expect, it } from "vite-plus/test";
import { mentionedIn, replaceMentions, withNames } from "./mentions.ts";

const [ana, sam] = ["0198f0aa-0000-7000-8000-00000000000a", "0198f0aa-0000-7000-8000-00000000000b"];

it("finds each person and agent once, however the ID is written", () => {
  const body = `<person:${sam}> and <agent:${ana.toUpperCase()}>, again <person:${sam}>`;
  expect(mentionedIn(body)).toEqual([
    { kind: "person", id: sam },
    { kind: "agent", id: ana },
  ]);
  expect(mentionedIn(`<page:${ana}> <person:x> person:${ana} <person:${ana}`)).toEqual([]);
});

it("puts something else in place of each", () => {
  const names = new Map([
    [ana, "Ana $& Co"],
    [sam, "Sam"],
  ]);
  const body = `<agent:${ana.toUpperCase()}>, ask <person:${sam}>.`;
  expect(replaceMentions(body, (kind, id) => `${kind} ${names.get(id)}`)).toBe(
    "agent Ana $& Co, ask person Sam.",
  );
  expect(withNames(body, (id) => names.get(id))).toBe("@Ana $& Co, ask @Sam.");
  names.delete(ana);
  expect(withNames(body, (id) => names.get(id))).toBe(`<agent:${ana.toUpperCase()}>, ask @Sam.`);
});
