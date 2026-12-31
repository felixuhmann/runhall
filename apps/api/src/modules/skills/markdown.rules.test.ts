import { describe, expect, it } from "vite-plus/test";
import { changedFiles, readFolder, writeFolder } from "./folder.rules.ts";
import { SKILL_LIMITS as limits } from "./limits.rules.ts";
import { checkWritten, parseSkill } from "./markdown.rules.ts";

const file = (path: string, text = "read me", mode = 0) => ({
  path,
  bytes: Buffer.from(text),
  mode,
});
const markdown = (fields = "", body = "Instructions") =>
  `---\nname: report\ndescription: Make a report\n${fields}---\n${body}`;
const skill = file("SKILL.md", markdown());

const long = (length: number) => markdown().replace("Make a report", "x".repeat(length));

describe("a long description", () => {
  it("is taken from elsewhere up to a limit of its own, and noted", () => {
    const folder = readFolder([file("SKILL.md", long(1068))]);
    expect(folder.description).toHaveLength(1068);
    expect(folder.warnings).toEqual([expect.stringContaining("1068 characters")]);
    expect(readFolder(writeFolder(folder)).description).toHaveLength(1068);
    expect(readFolder([file("SKILL.md", long(1024))]).warnings).toEqual([]);
    expect(() => readFolder([file("SKILL.md", long(limits.installedDescription + 1))])).toThrow(
      /5001 characters. The limit is 5000/u,
    );
  });

  it("is refused in a skill that is written here", () => {
    const { files: _, ...skill } = readFolder([file("SKILL.md", long(1025))]);
    expect(() => checkWritten(skill)).toThrow(/1025 characters. The limit is 1024/u);
    expect(checkWritten({ ...skill, description: "x".repeat(1024) }).description).toHaveLength(
      1024,
    );
  });
});

it("writes tools that came as a list the way the format has them", () => {
  const folder = readFolder([file("SKILL.md", markdown("allowed-tools: [Read, Write]\n"))]);
  expect(checkWritten(folder).frontmatter).toEqual({ "allowed-tools": "Read Write" });
});

describe("SKILL.md", () => {
  it("keeps optional and unknown fields and the entire body when written again", () => {
    const text = markdown(
      "license: MIT\ncompatibility: Python\nmetadata: {version: '1'}\nallowed-tools: Read Write\nother: [true, {nested: 2}]\n",
      "\nFirst\n---\nSecond\n",
    );
    const folder = readFolder([file("SKILL.md", "\uFEFF" + text.replaceAll("\n", "\r\n"))]);
    expect(folder).toMatchObject({
      name: "report",
      description: "Make a report",
      body: "\nFirst\n---\nSecond\n",
      frontmatter: {
        license: "MIT",
        compatibility: "Python",
        metadata: { version: "1" },
        "allowed-tools": "Read Write",
        other: [true, { nested: 2 }],
      },
    });
    expect(readFolder(writeFolder(folder))).toEqual(folder);
  });

  it.each([
    "",
    "name: report",
    "description: test",
    "name: report\ndescription: # todo",
    "name: report\ndescription: '  '",
    "name: report\ndescription: [invalid",
    "name: report\nname: other\ndescription: foo",
  ])("refuses a missing or invalid field in %s", (fields) => {
    expect(() => parseSkill(`---\n${fields}\n---\n`)).toThrow(/SKILL.md/u);
  });

  it.each([
    "metadata: {v: 1}",
    "compatibility: ''",
    "compatibility: " + "x".repeat(501),
    "license: [a]",
    "allowed-tools: [a]",
    "other: &x [*x]",
    "other: .inf",
  ])("refuses %s", (field) => {
    expect(() => parseSkill(markdown(field + "\n"))).toThrow(/SKILL.md/u);
  });

  it("checks the limits and the name before a save", () => {
    for (const name of ["Bad", "-a", "a-", "a--b", "a_b", "a".repeat(65)]) {
      expect(() => parseSkill(markdown().replace("report", name))).toThrow(/name/u);
    }
    expect(() => parseSkill(markdown().replace("Make a report", "a".repeat(1025)))).toThrow(
      /description.*1025.*1024/u,
    );
    expect(() => parseSkill(markdown("", "a".repeat(200_000)))).toThrow(/200000/u);
    expect(() => readFolder([file("SKILL.md", "no frontmatter")])).toThrow(/frontmatter/u);
    expect(() => readFolder([{ ...skill, bytes: Buffer.from([255]) }])).toThrow(/UTF-8/u);
    expect(() => parseSkill(markdown("", "a\0b"))).toThrow(/SKILL.md/u);
  });

  it("reports import repairs and a different folder name", () => {
    const folder = readFolder([
      file("weekly/SKILL.md", "---\nname: May Report!\ndescription: Make a report: May\n---\n"),
    ]);
    expect(folder.name).toBe("may-report");
    expect(folder.description).toBe("Make a report: May");
    expect(folder.warnings.join(" ")).toMatch(/May Report!/u);
    expect(folder.warnings.join(" ")).toMatch(/weekly/u);
    expect(readFolder(writeFolder(folder)).warnings).toEqual([]);
    // A folder of the same name says the same thing, so once is enough.
    const same = [file("May Report!/SKILL.md", markdown().replace("report", "May Report!"))];
    expect(readFolder(same).warnings).toHaveLength(1);
  });
});

describe("a skill folder", () => {
  it("finds scripts and retains unlinked files, including binary ones", () => {
    const folder = readFolder([
      skill,
      file("run", "", 0o755),
      file("script", "#!/bin/sh"),
      file("test.PY"),
      file("scripts/hello"),
      file("agents/openai.yaml"),
      { ...file("icon"), bytes: Buffer.from([0, 255]) },
    ]);
    expect(
      folder.files
        .filter((f) => f.isScript)
        .map((f) => f.path)
        .toSorted(),
    ).toEqual(["run", "script", "scripts/hello", "test.PY"]);
    expect(folder.files).toHaveLength(6);
    expect(readFolder(writeFolder(folder))).toEqual(folder);
  });

  it("refuses unsafe or ignored names on export too", () => {
    const folder = readFolder([skill]);
    for (const added of [file("../escape"), file("skill.md"), file(".git/config")]) {
      expect(() =>
        writeFolder({ ...folder, files: [{ ...added, isExecutable: false }] }),
      ).toThrow();
    }
  });

  it("names each omitted file", () => {
    const paths = [".git/config", "__MACOSX/icon", "sub/.DS_Store", "node_modules/file"];
    const folder = readFolder([
      skill,
      ...paths.map((path) => file(path)),
      file("link", "target", 0o12_0777),
    ]);
    expect(folder.files).toEqual([]);
    expect(folder.skipped.map((s) => s.path)).toEqual([...paths, "link"]);
    expect(folder.skipped.every((s) => s.reason.length > 0)).toBe(true);
  });

  it.each([
    "",
    "/a",
    "./a",
    "a/../b",
    "a//b",
    "a/",
    "C:/file",
    "x/C:foo",
    String.raw`a\b`,
    "x\u0000",
    "a\t",
    "a. ",
    "a.",
    "a".repeat(256),
  ])("refuses the path %j", (path) => {
    expect(() => readFolder([skill, file(path)])).toThrow(/path/u);
  });

  it("refuses ambiguous folders", () => {
    for (const paths of [["A", "a"], ["e\u0301", "é"], ["a", "A/b"], ["a/b", "a"], ["skill.md"]]) {
      expect(() => readFolder([skill, ...paths.map((path) => file(path))])).toThrow(/path/u);
    }
    expect(() => readFolder([file("skill.md")])).toThrow(/SKILL.md/u);
    expect(() => readFolder([file("report/SKILL.md", markdown()), file("other/a")])).toThrow(
      /SKILL.md/u,
    );
  });

  it("enforces file count, file size and total size", () => {
    const big = Buffer.alloc(limits.fileBytes);
    expect(() =>
      readFolder([skill, { ...file("big"), bytes: Buffer.alloc(big.length + 1) }]),
    ).toThrow(/big.*5000001.*5000000/u);
    expect(() =>
      readFolder([skill, ...Array.from({ length: 500 }, (_, i) => file(String(i)))]),
    ).toThrow(/501.*500/u);
    expect(() =>
      readFolder([
        skill,
        ...Array.from({ length: 4 }, (_, i) => ({ ...file(String(i)), bytes: big })),
      ]),
    ).toThrow(/20000000/u);
  });

  it("compares the folder independently of its location and file order", () => {
    const first = readFolder([skill, file("a"), file("b")]);
    expect(
      readFolder([file("report/b"), file("report/a"), file("report/SKILL.md", markdown())]).hash,
    ).toBe(first.hash);
    for (const changed of [file("a", "new"), file("c"), file("a", "read me", 0o755)]) {
      expect(readFolder([skill, changed, file("b")]).hash).not.toBe(first.hash);
    }
    expect(
      readFolder([file("SKILL.md", markdown("", "other")), file("a"), file("b")]).hash,
    ).not.toBe(first.hash);
  });
});

it("imports a list of allowed tools without changing the authored format", () => {
  const text = markdown("allowed-tools: [Read, Write, 'Bash(git:*)']\n");
  expect(() => parseSkill(text)).toThrow(/allowed-tools/u);
  const imported = readFolder([file("SKILL.md", text)]);
  expect(readFolder(writeFolder(imported)).frontmatter["allowed-tools"]).toEqual([
    "Read",
    "Write",
    "Bash(git:*)",
  ]);
  expect(() => readFolder([file("SKILL.md", markdown("allowed-tools: [Read, 3]\n"))])).toThrow(
    /allowed-tools/u,
  );
});

it("tracks a mode-only change independently of the Script label", () => {
  const before = readFolder([skill, file("task.py", "go", 0o644)]);
  const after = readFolder([skill, file("task.py", "go", 0o755)]);
  expect(before.files[0]).toMatchObject({ isExecutable: false, isScript: true });
  expect(after.files[0]).toMatchObject({ isExecutable: true, isScript: true });
  expect(changedFiles(before, after)).toEqual(["task.py"]);
  expect(readFolder(writeFolder(after)).hash).toBe(after.hash);
});

it("rejects a folder whose formatted SKILL.md would exceed the folder limit", () => {
  const header = file("SKILL.md", markdown("other: [1,2,3,4,5]\n"));
  const bytes = Buffer.alloc(limits.fileBytes);
  expect(() =>
    readFolder([
      header,
      ...["a", "b", "c"].map((path) => ({ path, mode: 0, bytes })),
      { path: "d", mode: 0, bytes: bytes.subarray(header.bytes.length) },
    ]),
  ).toThrow(/20000018.*20000000/u);
});
