import { describe, expect, it } from "vite-plus/test";
import { SKILL_LIMITS as limits } from "./limits.rules.ts";
import { listSkills, parseGitHubSource } from "./sources.rules.ts";

const commit = "abc12345".repeat(5);
const source = {
  kind: "github",
  owner: "team",
  repo: "skills",
  ref: "HEAD",
  path: "",
  target: "tree",
} as const;
const file = (path: string, text: string) => ({ path, mode: 0, bytes: Buffer.from(text) });
const markdown = (name: string) => `---\nname: ${name}\ndescription: Check it\n---\nGo`;

describe("GitHub links", () => {
  it.each([
    ["team/skills", "HEAD", ""],
    ["https://github.com/team/skills.git/", "HEAD", ""],
    ["github.com/team/skills/tree/main", "main", ""],
    [
      "https://github.com/team/skills/tree/feature%2Fmay/skills/check/",
      "feature/may",
      "skills/check",
    ],
    [`https://github.com/team/skills/commit/${commit}`, commit, ""],
    [`https://github.com/team/skills/tree/${commit}/a%20b`, commit, "a b"],
    [
      "https://github.com/team/skills/blob/main/check/SKILL.md?plain=1#L8",
      "main",
      "check/SKILL.md",
    ],
    ["https://github.com/team/skills/blob/main/SKILL.md", "main", "SKILL.md"],
  ])("reads %s", (link, ref, path) => {
    expect(parseGitHubSource(link)).toEqual({
      ...source,
      ref,
      path,
      target: link.includes("/blob/") ? "blob" : "tree",
    });
  });

  it.each([
    "https://example.com/team/skills",
    "https://github.com:443/team/skills",
    "https://user@github.com/team/skills",
    "http://github.com/team/skills",
    "team/..",
    "owner/repo/tree/a",
    "https://github.com/team/skills/tree/main/../a",
    "https://github.com/team/skills/tree/%2e%2e",
    "https://github.com/team/skills/tree/main/%5Ca",
    "https://github.com/team/skills/tree/main/a%2F..%2Fb",
    "https://github.com/team/skills/tree/main/invalid%",
    "https://github.com/team/skills/blob/main",
    "https://github.com/team/skills/commit/main",
    "https://github.com/team/skills/pulls/4",
  ])("refuses %s", (link) => {
    expect(() => parseGitHubSource(link)).toThrow();
  });
});

describe("skill discovery", () => {
  it("checks paths before stripping a folder name", () => {
    expect(() => listSkills([file("../ok/SKILL.md", markdown("ok"))])).toThrow(/path/u);
  });

  it("lists problems beside working skills, groups nested files and lists identical copies once", () => {
    const result = listSkills([
      file("a/nested/SKILL.md", markdown("nested")),
      file("a/SKILL.md", markdown("a")),
      file("b/SKILL.md", "bad"),
      file("c/SKILL.md", markdown("c")),
      file("d/SKILL.md", markdown("c")),
      file("node_modules/module/SKILL.md", markdown("ignored")),
    ]);
    expect(result.skills).toMatchObject([
      { path: "a", folder: { name: "a", files: [{ path: "nested/SKILL.md" }] } },
      { path: "b", reason: expect.stringContaining("SKILL.md") },
      { path: "c", folder: { name: "c" } },
    ]);
  });

  it("only discovers direct skills in a plugin, including one in a wrapping folder", () => {
    for (const prefix of ["", "plugin/"]) {
      const entries = [
        file(
          prefix + "plugin.json",
          JSON.stringify({
            name: "team.tools",
            $schema: "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json",
          }),
        ),
        file(prefix + "skills/check/SKILL.md", markdown("check")),
        file(prefix + "skills/more/deeper/SKILL.md", markdown("deeper")),
        file(prefix + "other/SKILL.md", markdown("other")),
      ];
      expect(listSkills(entries).skills).toMatchObject([
        { path: "skills/check", folder: { name: "check" } },
      ]);
      expect(() => listSkills([file(prefix + "plugin.json", "{}"), ...entries.slice(1)])).toThrow(
        /plugin.json/u,
      );
    }
  });

  it("requires a skill and limits how many folders one link can open", () => {
    expect(() => listSkills([file("README.md", "Hello")])).toThrow(/no skill/u);
    expect(() =>
      listSkills(
        Array.from({ length: limits.skills + 1 }, (_, i) => file(`${i}/SKILL.md`, markdown("a"))),
      ),
    ).toThrow(/100/u);
    expect(() => listSkills([file("a/b/c/d/e/f/g/SKILL.md", markdown("g"))])).toThrow(/6/u);
  });
});

const pluginEntries = (version: string) => [
  file(
    "plugin.json",
    JSON.stringify({
      name: "team",
      $schema: `https://agent-plugins.org/schemas/${version}/plugin.schema.json`,
    }),
  ),
  file("skills/check/SKILL.md", markdown("check")),
];

it("accepts both plugin layouts and explains an unsupported version", () => {
  for (const version of ["1.0.0", "1.1.0"]) {
    expect(listSkills(pluginEntries(version)).skills).toMatchObject([{ path: "skills/check" }]);
  }
  expect(() => listSkills(pluginEntries("2.0.0"))).toThrow(/2\.0\.0.*skills\//u);
});

it("reports each skipped file once, including omissions outside the wrapper", () => {
  const preview = listSkills([
    file("dir/SKILL.md", markdown("dir")),
    file("__MACOSX/dir/._SKILL.md", ""),
    file(".DS_Store", ""),
    file("dir/.git/config", ""),
  ]);
  expect(preview.skipped).toEqual(
    ["__MACOSX/dir/._SKILL.md", ".DS_Store", "dir/.git/config"].map((path) => ({
      path,
      reason: expect.any(String),
    })),
  );
});

it("names each part of a plugin that Runhall does not run, and why", () => {
  const { url, ...local } = { url: "https://post.example/mcp", type: "stdio", command: "run" };
  const type = "streamable-http";
  const parts = (hooks: string) =>
    listSkills([
      ...pluginEntries("1.0.0"),
      file("hooks.json", hooks),
      file(
        "mcp.json",
        JSON.stringify({
          $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
          mcpServers: { local, old: { type: "sse", url }, fixed: { type, url, headers: {} } },
        }),
      ),
    ]).skipped;
  const servers = [
    { path: "mcp.json · local", reason: expect.stringContaining("local program") },
    { path: "mcp.json · old", reason: expect.stringContaining("Streamable HTTP") },
    { path: "mcp.json · fixed", reason: expect.stringContaining("fixed headers") },
  ];
  const reason = "Runhall does not run hooks.";
  expect(parts(JSON.stringify({ hooks: { PreToolUse: [], Stop: [] } }))).toEqual([
    ...servers,
    { path: "hooks.json · PreToolUse", reason },
    { path: "hooks.json · Stop", reason },
  ]);
  expect(parts("{")).toEqual([...servers, { path: "hooks.json", reason }]);
});

const offeredAt = (url: string) =>
  listSkills([
    ...pluginEntries("1.0.0"),
    file(
      "mcp.json",
      JSON.stringify({
        $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
        mcpServers: { Mail: { type: "streamable-http", url } },
      }),
    ),
  ]);

it("counts the letters in the address of a server as it is saved", () => {
  expect(offeredAt("https://post.example/ä").servers).toEqual([
    { name: "Mail", address: "https://post.example/%C3%A4" },
  ]);
  expect(offeredAt("https://post.example/" + "ä".repeat(340))).toMatchObject({
    servers: [],
    skipped: [{ path: "mcp.json · Mail", reason: "Use an address of 2,048 characters or fewer." }],
  });
});

it("limits a plugin manifest before unpacking it", () => {
  const entries = [
    {
      path: "plugin.json",
      mode: 0,
      size: limits.fileBytes + 1,
      read: () => {
        throw new Error("Inflated");
      },
    },
    ...pluginEntries("1.0.0").slice(1),
  ];
  expect(() => listSkills(entries)).toThrow(/plugin.json.*5000000/u);
});
