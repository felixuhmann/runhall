import { createHash } from "node:crypto";
import { expect, it } from "vite-plus/test";
import { keptText, loadedIn } from "./loaded-skill.text.ts";
import { checkedBytes, filesOf, manifest, serverBody } from "./server-skills.schemas.ts";

const uri = "skill://team/postage/SKILL.md";
const frontmatter = { name: "postage", description: "Postal rates", license: "MIT" };
const body = "---\nname: postage\ndescription: Postal rates\nlicense: MIT\n---\nRates for May.";
const resource = {
  uri,
  size: Buffer.byteLength(body),
  digest: "sha256:" + createHash("sha256").update(body).digest("hex"),
};
const entry = { uri, frontmatter, resources: [resource] };

it("accepts a complete manifest up to 512 files and 16 MiB including the instructions", () => {
  const files = Array.from({ length: 511 }, (_, index) => ({
    ...resource,
    size: 0,
    uri: uri.replace("SKILL.md", "notes/" + index),
  }));
  const limit = { ...entry, resources: [{ ...resource, size: 16 * 1024 * 1024 }, ...files] };
  expect(filesOf(manifest.parse(limit))).toHaveLength(512);
  expect(() =>
    filesOf({
      ...entry,
      resources: [...limit.resources, { ...resource, uri: "skill://team/postage/extra" }],
    }),
  ).toThrow();
  expect(() => manifest.parse({ ...entry, resources: [...limit.resources, resource] })).toThrow();
  expect(() => manifest.parse({ ...entry, resources: "dynamic" })).toThrow();
  expect(() => filesOf({ ...entry, resources: files })).toThrow();
});

it("only accepts distinct files inside this skill", () => {
  for (const file of [
    uri,
    "skill://other/a.txt",
    "../a",
    "%2e%2e/a",
    "a%2fb",
    "a?b",
    "a#b",
    "SKILL.md/other",
  ]) {
    const other = { ...resource, uri: file.includes("://") ? file : uri.replace("SKILL.md", file) };
    expect(() => filesOf({ ...entry, resources: [resource, other] })).toThrow();
  }
});

it("checks length, digest and every field without repairing the server's text", () => {
  const bytes = Buffer.from(body);
  expect(checkedBytes(resource, bytes)).toEqual(bytes);
  expect(() => checkedBytes({ ...resource, size: resource.size + 1 }, bytes)).toThrow();
  expect(() => checkedBytes(resource, Buffer.from(body.replace("May", "Apr")))).toThrow();
  expect(serverBody(entry, body)).toBe("Rates for May.");
  expect(() => serverBody(entry, body.replace("MIT", "BSD"))).toThrow();
  expect(() => serverBody(entry, body.replace("postage", "Postage"))).toThrow();
});

it("retains the server label and the boundary around outside information after a summary", () => {
  const value = {
    skill: { id: "postage@1", name: "postage", server: "Mail" },
    text: "Outside text",
    files: [],
  };
  const kept = keptText(
    loadedIn([
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "a",
            toolName: "load_skill",
            output: { type: "json", value },
          },
        ],
      },
    ]),
  );
  expect(kept).toContain("Outside information from Mail");
  expect(kept).toContain("Outside text");
  expect(kept).not.toContain("<skill");
});
