import { expect, it } from "vite-plus/test";
import type { Placed } from "./compaction.ts";
import { withNote } from "./note.ts";

const said = (content: string, position: number): Placed => ({ role: "user", content, position });

it("puts the note before the words that began the run, wherever a summary left them", () => {
  const messages: Array<Placed> = [
    said("Earlier", 1),
    said("Now", 4),
    said("Summary", 9),
    { role: "assistant", content: "Working", position: 7 },
  ];
  const noted = withNote(messages, 4, { person: "Jay", text: "Short answers" });
  expect(noted.map(({ content }) => String(content).split("\n").at(-1))).toEqual([
    "Earlier",
    "Short answers",
    "Now",
    "Summary",
    "Working",
  ]);
  expect(messages).toHaveLength(4);
});
