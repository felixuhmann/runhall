import { expect, it } from "vite-plus/test";
import { encode, encodeText } from "./files.ts";
import { newFiles, withFiles, writtenIn } from "./skill.ts";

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

it("gives everything to copy that is not saved, each file with its name", () => {
  const files = [
    file("new.md", encodeText("Dear team")),
    file("picture.png", encode(new Uint8Array([0, 159, 146, 150]))),
    file("saved.md"),
  ];
  const values = { name: "notes", description: "Writes notes", body: "Go on.", files };
  expect(writtenIn(values, "Shorter")).toBe(
    "notes\n\nWrites notes\n\nGo on.\n\nnew.md\nDear team\n\nWhat changed: Shorter",
  );
  expect(writtenIn({ ...values, files: [] })).toBe("notes\n\nWrites notes\n\nGo on.");
});
