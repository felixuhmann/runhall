import { zipSync } from "fflate";
import { describe, expect, it } from "vite-plus/test";
import { SKILL_LIMITS as limits } from "../runs/limits.rules.ts";
import { readFolder } from "./markdown.rules.ts";
import { readZip, writeZip } from "./zip.rules.ts";

const markdown = Buffer.from("---\nname: test\ndescription: Check it\n---\nGo");
function archive() {
  const zip = Buffer.from(zipSync({ "test/SKILL.md": markdown }));
  return { zip, directory: zip.readUInt32LE(zip.length - 6) };
}

describe("skill archives", () => {
  it("reads stored, deflated and empty files, and writes a folder with executable modes", () => {
    const { entries, comment } = readZip(
      zipSync({
        "test/": new Uint8Array(),
        "test/SKILL.md": markdown,
        "test/empty": new Uint8Array(),
        "test/π": [Buffer.from([1, 255]), { level: 0, os: 3, attrs: 0o755 << 16 }],
      }),
    );
    expect(comment).toBe("");
    expect(entries).toHaveLength(3);
    const folder = readFolder(entries);
    expect(folder.files).toContainEqual({
      path: "π",
      isExecutable: true,
      bytes: Buffer.from([1, 255]),
      isScript: true,
    });
    expect(readFolder(readZip(writeZip(folder)).entries)).toEqual(folder);
  });

  it.each(["../escape", "/absolute", "C:/drive", "x/../../a", "./a", String.raw`foo\bar`, "../"])(
    "refuses %s even outside a skill",
    (path) => {
      expect(() => readZip(zipSync({ [path]: Buffer.alloc(0) }))).toThrow(/path/u);
    },
  );

  it("refuses links, duplicate paths and excessive compression", () => {
    const linked = readZip(
      zipSync({ "SKILL.md": markdown, link: [markdown, { os: 3, attrs: 0o12_0777 << 16 }] }),
    );
    expect(readFolder(linked.entries)).toMatchObject({
      files: [],
      skipped: [{ path: "link", reason: expect.stringMatching(/link/u) }],
    });
    expect(() => readZip(zipSync({ a: markdown, A: markdown }))).toThrow(/path/u);
    expect(() => readZip(zipSync({ large: Buffer.alloc(100_000) }))).toThrow(/large.*ratio/u);
  });

  it("rejects a truncated or split archive, ZIP64 and an incorrect entry count", () => {
    const { zip } = archive();
    expect(() => readZip(zip.subarray(0, -1))).toThrow(/zip/iu);
    expect(() => readZip(Buffer.alloc(10))).toThrow(/zip/iu);
    zip.writeUInt16LE(1, zip.length - 18);
    expect(() => readZip(zip)).toThrow(/zip/iu);
    zip.writeUInt16LE(0, zip.length - 18);
    for (const count of [0, 2, limits.archiveEntries + 1, 65_535]) {
      zip.writeUInt16LE(count, zip.length - 14);
      zip.writeUInt16LE(count, zip.length - 12);
      expect(() => readZip(zip)).toThrow(/zip/iu);
    }
    expect(() => readZip(new Uint8Array(limits.downloadBytes + 1))).toThrow(/50000000/u);
  });

  it("checks the declared sizes before it inflates anything", () => {
    const large = readZip(
      zipSync({ "SKILL.md": [Buffer.alloc(limits.fileBytes + 1), { level: 0 }] }),
    );
    expect(() => readFolder(large.entries)).toThrow(/SKILL.md.*5000000/u);
    const many = Buffer.from(
      zipSync(
        Object.fromEntries(Array.from({ length: 21 }, (_, i) => [String(i), Buffer.alloc(25_000)])),
        { level: 0 },
      ),
    );
    let offset = many.readUInt32LE(many.length - 6);
    for (let i = 0; i < 21; i++) {
      many.writeUInt16LE(8, offset + 10);
      many.writeUInt16LE(8, many.readUInt32LE(offset + 42) + 8);
      many.writeUInt32LE(limits.fileBytes, offset + 24);
      many.writeUInt32LE(limits.fileBytes, many.readUInt32LE(offset + 42) + 22);
      offset += 46 + many.readUInt16LE(offset + 28);
    }
    expect(() => readZip(many)).toThrow(/100000000/u);
  });

  it("checks actual output size, checksum and the local header", () => {
    for (const [offset, value] of [
      [8, 1],
      [10, 99],
      [16, 111],
      [24, 4],
      [24, markdown.length + 1],
      [42, 9999],
    ] as const) {
      const { zip, directory } = archive();
      zip.writeUInt32LE(value, directory + offset);
      if (offset === 24 || offset === 16) {
        zip.writeUInt32LE(value, offset - 2);
      }
      expect(() => readFolder(readZip(zip).entries)).toThrow(/SKILL.md/u);
    }
    const { zip } = archive();
    zip.write("../", 30);
    expect(() => readFolder(readZip(zip).entries)).toThrow(/SKILL.md/u);
  });
});

it("checks each folder's file count before reading even its first deflated file", () => {
  const zip = Buffer.from(
    zipSync({
      "SKILL.md": markdown,
      ...Object.fromEntries(
        Array.from({ length: 500 }, (_, i) => ["file" + i, Buffer.from("data")]),
      ),
    }),
  );
  zip[30 + "SKILL.md".length] = 255;
  expect(() => readFolder(readZip(zip).entries)).toThrow(/501.*500/u);
});

it("checks each folder's declared total before reading a damaged file", () => {
  const zip = Buffer.from(
    zipSync({
      "SKILL.md": markdown,
      ...Object.fromEntries(
        Array.from({ length: 4 }, (_, i) => [
          "file" + i,
          [Buffer.alloc(limits.fileBytes), { level: 0 }],
        ]),
      ),
    }),
  );
  zip[30 + "SKILL.md".length] = 255;
  expect(() => readFolder(readZip(zip).entries)).toThrow(/20000000/u);
});
