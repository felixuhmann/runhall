import { expect, it } from "vite-plus/test";
import { newFiles, withFiles } from "./skill.ts";

const file = (path: string, content: string | null = null, isExecutable = false) => ({
  path,
  content,
  isExecutable,
});

it("adds files in order, and one that was there can still run", () => {
  const files = [file("notes.md"), file("run.sh", null, true)];
  expect(
    withFiles(files, [
      { path: "run.sh", content: "bmV3" },
      { path: "a.md", content: "" },
    ]),
  ).toEqual([file("a.md", ""), file("notes.md"), file("run.sh", "bmV3", true)]);
  expect(files).toHaveLength(2);
});

it("sends the content of every file of a new skill", () => {
  expect(newFiles([file("empty.md"), file("full.md", "bmV3")])).toEqual([
    file("empty.md", ""),
    file("full.md", "bmV3"),
  ]);
});
