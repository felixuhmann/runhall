import type { SharePreview } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { chosenIn, decideAll, isIncluded, isUndecided } from "./sharing.ts";

const file = { id: "plan", name: "plan.txt", size: 3 };
const message = (position: number, text: string, files = [] as Array<typeof file>) => ({
  position,
  text,
  by: "mira",
  for: null,
  isAnswer: false,
  at: "2026-12-01T09:00:00.000Z",
  linksRemoved: 0,
  files,
});
const preview: SharePreview = {
  review: "seen",
  agent: { id: "research", name: "Research", face: "📊" },
  model: null,
  people: [],
  names: {},
  messages: [message(1, "", [file]), message(3, "Second"), message(5, "Third")],
};
const NONE = new Set<string>();

it("names the copy after the first thing that goes along", () => {
  const all = decideAll(preview.messages, true);
  expect(chosenIn(preview, all, NONE)).toEqual({
    agentId: "research",
    review: "seen",
    leftOut: [],
    files: [],
    name: "Second",
  });
  expect(chosenIn(preview, all, new Set(["plan"]))).toMatchObject({
    files: ["plan"],
    name: "plan.txt",
  });
});

it("shows the name as short as the copy gets it, and names a file once", () => {
  const messages = [message(1, "🙂".repeat(201), [file]), message(2, "Again", [file])];
  expect(
    chosenIn({ ...preview, messages }, decideAll(messages, true), new Set(["plan"])),
  ).toMatchObject({ name: "🙂".repeat(200), files: ["plan"] });
});

it("shares nothing when only a message without its file is left", () => {
  const first = new Map(decideAll(preview.messages, false)).set(1, { text: "", isIncluded: true });
  expect(chosenIn(preview, first, NONE)).toBeNull();
  expect(chosenIn(preview, first, new Set(["plan"]))).toMatchObject({ leftOut: [3, 5] });
  expect(chosenIn(preview, decideAll(preview.messages, false), new Set(["plan"]))).toBeNull();
});

it("leaves out what is new or changed until someone decides, and keeps every other decision", () => {
  const decided = new Map(decideAll(preview.messages, true)).set(5, {
    text: "Third",
    isIncluded: false,
  });
  const news = [
    message(1, "", [file]),
    message(3, "Changed"),
    message(5, "Third"),
    message(7, "New"),
  ];
  expect(news.map((it) => isUndecided(decided, it))).toEqual([false, true, false, true]);
  expect(news.map((it) => isIncluded(decided, it))).toEqual([true, false, false, false]);
});
