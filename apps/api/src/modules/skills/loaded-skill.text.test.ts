import { describe, expect, it } from "vite-plus/test";
import { loadedSkill, startSkill } from "./loaded-skill.text.ts";
import { textOf } from "@company/shared";

const report = { id: "1", name: "report", version: 2 };
const file = (path: string, isScript = false) => ({ path, size: 1200, isScript });

describe("a loaded skill", () => {
  it("names its files and where a command finds them", () => {
    const files = [file("notes.md"), file("scripts/check.sh", true)];
    expect(loadedSkill(report, { body: "Go", files })).toEqual({
      skill: report,
      text: "Go",
      files: ["notes.md (1,200 bytes)", "scripts/check.sh (1,200 bytes, script)"],
      note: expect.stringMatching(
        /^For run_command, its files are in skills\/1-2\/report .* your own copy/u,
      ),
    });
    expect(loadedSkill(report, { body: "Go", files: [] })).not.toHaveProperty("note");
    expect(loadedSkill(report, { body: "Go", files }, 0, ["Needs Gmail."]).note).toMatch(
      /^Needs Gmail\. .* its files are in skills\//u,
    );
  });

  it("counts by folder what comes after the first 100 files", () => {
    const files = [
      ...Array.from({ length: 100 }, (_, index) => file(`a/${index}`)),
      file("b/1"),
      file("b/2"),
      file("last"),
    ];
    const { files: named = [] } = loadedSkill(report, { body: "", files });
    expect(named).toHaveLength(102);
    expect(named.slice(100)).toEqual(["b/: 2 more", "./: 1 more"]);
  });

  it("comes in parts, and only the first names the files", () => {
    const body = "x".repeat(20_000) + "end";
    const first = loadedSkill(report, { body, files: [file("notes.md")] });
    expect(first.more).toContain("from: 20000");
    expect(loadedSkill(report, { body, files: [file("notes.md")] }, 20_000)).toEqual({
      skill: report,
      text: "end",
    });
    expect(startSkill(first, []).text).toContain("Read on with load_skill and from: 20000.");
  });
});

it("reads text and nothing else", () => {
  expect(textOf(Buffer.from("Grüße"))).toBe("Grüße");
  expect(textOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
  expect(textOf(Buffer.from("a\0b"))).toBeNull();
});
