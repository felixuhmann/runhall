import { expect, it } from "vite-plus/test";
import { toActivity } from "./activity.rules.ts";
import { prefixFor } from "./issues.rules.ts";

it.each([
  ["Forma", "FOR"],
  ["3 Ox", "OX"],
  ["Ö & Co", "CO"],
  ["北京", "ISS"],
  ["A1", "ISS"],
])("numbers the issues of %s with %s", (name, prefix) => {
  expect(prefixFor(name)).toBe(prefix);
});

const at = (minute: number) => `2027-01-05T09:0${minute}:00.000Z`;

it("tells what happened in one order, with titles and texts from their versions", () => {
  const by = { name: "Ana", face: null };
  const thread = null;
  const [sam, kim] = ["Sam", "Kim"].map((name) => ({ userId: `id-${name}`, name }));
  const lines = toActivity(
    [
      { by, thread, at: at(0), number: 1, title: "One", before: null, isNewText: true },
      { by, thread, at: at(2), number: 4, title: "Two", before: "One", isNewText: true },
      { by, thread, at: at(4), number: 5, title: "Two", before: "Two", isNewText: true },
    ],
    [
      { by, thread, at: at(1), kind: "assignee", detail: { from: null, to: "id-Sam" } },
      { by, thread, at: at(2), kind: "status", detail: { from: "todo", to: "done" } },
      { by, thread, at: at(3), kind: "assignee", detail: { from: "id-Sam", to: "id-Kim" } },
      { by, thread, at: at(5), kind: "assignee_left", detail: { userId: "id-Kim" } },
    ],
    [],
    (userId) => userId.slice(3),
  );
  expect(lines).toEqual([
    { kind: "created", by, thread, at: at(0) },
    { kind: "assignee", by, thread, at: at(1), from: null, to: sam },
    { kind: "title", by, thread, at: at(2), from: "One", to: "Two" },
    { kind: "text", by, thread, at: at(2) },
    { kind: "status", by, thread, at: at(2), from: "todo", to: "done" },
    { kind: "assignee", by, thread, at: at(3), from: sam, to: kim },
    { kind: "text", by, thread, at: at(4) },
    { kind: "assignee_left", by, thread, at: at(5), who: kim },
  ]);
});

it("puts replies under their comment and leaves out deleted ones without any", () => {
  const by = { name: "Ana", face: null };
  const thread = null;
  const comment = (id: string, minute: number, body: string | null, parentId: string | null) => ({
    id,
    parentId,
    authorId: "ana",
    by,
    thread,
    at: at(minute),
    body,
    mentions: [],
    editedAt: null,
  });
  const lines = toActivity(
    [{ by, thread, at: at(0), number: 1, title: "One", before: null, isNewText: true }],
    [{ by, thread, at: at(2), kind: "restored", detail: {} }],
    [
      comment("first", 1, "Paid?", null),
      comment("deleted with a reply", 2, null, null),
      comment("deleted", 3, null, null),
      comment("reply", 4, "No.", "first"),
      comment("deleted reply", 5, null, "first"),
      comment("other reply", 6, "Yes.", "deleted with a reply"),
      comment("deleted reply of a deleted one", 7, null, "deleted"),
    ],
    () => "",
  );
  expect(lines.map((line) => (line.kind === "comment" ? line.id : line.kind))).toEqual([
    "created",
    "first",
    "restored",
    "deleted with a reply",
  ]);
  expect(
    lines.flatMap((line) => (line.kind === "comment" ? [line.replies.map(({ id }) => id)] : [])),
  ).toEqual([["reply"], ["other reply"]]);
});
