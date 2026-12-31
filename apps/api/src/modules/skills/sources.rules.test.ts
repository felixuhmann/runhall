import { zipSync } from "fflate";
import type { Zippable } from "fflate";
import type { GuardedFetchOptions } from "guarded-fetch";
import { describe, expect, it } from "vite-plus/test";
import { readGitHub } from "./github.client.ts";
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

function repository(files: Zippable, wrapper = "skills-main", revision = commit) {
  const zip = Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, value]) => [wrapper + "/" + name, value]),
      ),
    ),
  );
  zip.writeUInt16LE(revision.length, zip.length - 2);
  return new Response(Buffer.concat([zip, Buffer.from(revision)]));
}

function download(revision: string, text: string) {
  return repository(
    {
      "check/SKILL.md": Buffer.from(markdown("check")),
      "check/references/guide.md": Buffer.from(text),
      "check/scripts/check.sh": Buffer.from("echo ok"),
      "other/SKILL.md": Buffer.from(markdown("other")),
      ...Object.fromEntries(
        Array.from({ length: 200 }, (_, i) => ["check/agents/" + i, Buffer.from("extra")]),
      ),
    },
    "skills-" + revision,
    revision,
  );
}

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

  it("downloads once per preview or install and pins what was shown when the branch moves", async () => {
    const requests: Array<string> = [];
    const send = async (url: string | URL, options?: GuardedFetchOptions) => {
      expect(options).toMatchObject({
        redirect: "error",
        allowedHosts: ["codeload.github.com"],
        httpsOnly: true,
      });
      requests.push(String(url));
      if (requests.length > 1 && !String(url).endsWith(commit)) {
        return download("f".repeat(40), "changed");
      }
      return download(commit, "May");
    };
    const link = parseGitHubSource("https://github.com/team/skills/tree/main/check");
    const preview = await readGitHub(link, undefined, send);
    expect(preview.commit).toBe(commit);
    expect(preview.skills).toHaveLength(1);
    const item = preview.skills[0];
    if (!item || !("folder" in item)) {
      throw new Error("Missing skill");
    }
    expect(item.path).toBe("check");
    expect(item.folder.files).toHaveLength(202);
    expect(item.folder.files).toContainEqual(
      expect.objectContaining({ path: "scripts/check.sh", isScript: true }),
    );
    expect(item.folder.files).toContainEqual(
      expect.objectContaining({ path: "references/guide.md", bytes: Buffer.from("May") }),
    );
    const installed = await readGitHub(link, preview.commit, send);
    expect(installed).toEqual(preview);
    expect(requests).toEqual([
      "https://codeload.github.com/team/skills/zip/main",
      `https://codeload.github.com/team/skills/zip/${commit}`,
    ]);
  });

  it("refuses a missing, invalid or different commit", async () => {
    for (const id of ["", "abc", "z".repeat(40), "f".repeat(40)]) {
      await expect(readGitHub(source, commit, async () => download(id, "May"))).rejects.toThrow(
        /commit/u,
      );
    }
    await expect(readGitHub(source, "main", async () => download(commit, "May"))).rejects.toThrow(
      /commit/u,
    );
  });

  it.each([
    [404, /public repository/u],
    [403, /15 minutes/u],
    [429, /2 minutes/u],
    [500, /GitHub/u],
  ] as const)("explains HTTP %s", async (status, reason) => {
    await expect(
      readGitHub(
        source,
        undefined,
        async () =>
          new Response(null, { status, headers: status === 429 ? { "retry-after": "61" } : {} }),
      ),
    ).rejects.toThrow(reason);
  });

  it("counts the bytes as they arrive, without a content length", async () => {
    const block = new Uint8Array(1_000_000);
    let cancelled = false;
    const body = new ReadableStream({
      pull(controller) {
        controller.enqueue(block);
      },
      cancel() {
        cancelled = true;
      },
    });
    await expect(readGitHub(source, undefined, async () => new Response(body))).rejects.toThrow(
      /50 MB/u,
    );
    expect(cancelled).toBe(true);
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

const check = { "check/SKILL.md": Buffer.from(markdown("check")) };
const tree = parseGitHubSource("github.com/team/skills/tree/main/check");

it("counts a stable path under both branch and commit wrappers", async () => {
  const files = { ...check, ["check/references/" + "r".repeat(196) + ".md"]: Buffer.from("guide") };
  const preview = await readGitHub(tree, undefined, async () => repository(files));
  const installed = await readGitHub(tree, commit, async () =>
    repository(files, "skills-" + commit),
  );
  expect(installed.skills).toEqual(preview.skills);
});

it("skips a root link and leaves an oversized sibling out of a folder selection", async () => {
  const files: Zippable = {
    ...check,
    "CLAUDE.md": [Buffer.from("readme"), { os: 3, attrs: 0o12_0777 << 16 }],
    "big/SKILL.md": Buffer.from(markdown("big")),
    "big/image": [Buffer.alloc(limits.fileBytes + 1), { level: 0 }],
  };
  const preview = await readGitHub(tree, undefined, async () => repository(files));
  expect(preview.skills).toMatchObject([{ path: "check", folder: { name: "check" } }]);
  expect(preview.skipped).toMatchObject([
    { path: "CLAUDE.md", reason: expect.stringMatching(/link/u) },
  ]);
  const all = await readGitHub(source, undefined, async () => repository(files));
  expect(all.skills).toMatchObject([
    { path: "big", reason: expect.stringContaining("5000001") },
    { path: "check" },
  ]);
});

it("never inflates a link or an unrelated file", async () => {
  for (const mode of [0o12_0777, 0o644]) {
    const response = repository({
      other: [Buffer.from("data"), { os: 3, attrs: mode << 16 }],
      ...check,
    });
    const zip = Buffer.from(await response.arrayBuffer());
    zip[30 + "skills-main/other".length] = 255;
    const preview = await readGitHub(tree, undefined, async () => new Response(zip));
    expect(preview.skills).toMatchObject([{ path: "check", folder: { name: "check" } }]);
  }
});

it.each(["tree/feature/may/check", "blob/feature/may/check/SKILL.md"])(
  "resolves the slash branch in %s",
  async (suffix) => {
    const link = parseGitHubSource("github.com/team/skills/" + suffix);
    const calls: Array<string> = [];
    const send = async (url: string | URL) => {
      calls.push(String(url).split("/zip/")[1] ?? "");
      return String(url).endsWith("feature/may")
        ? repository(check)
        : new Response(null, { status: 404 });
    };
    const preview = await readGitHub(link, undefined, send);
    expect(preview.source).toMatchObject({ ref: "feature/may", path: "check" });
    await expect(readGitHub(preview.source, commit, send)).rejects.toThrow(/public repository/u);
    expect(calls).toEqual(["feature", "feature/may", commit]);
  },
);

it("stops guessing refs after five downloads", async () => {
  const link = parseGitHubSource("github.com/team/skills/tree/a/b/c/d/e/f/g");
  let calls = 0;
  await expect(
    readGitHub(link, undefined, async () => {
      calls++;
      return new Response(null, { status: 404 });
    }),
  ).rejects.toThrow(/public repository/u);
  expect(calls).toBe(5);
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

const blob = (path: string) => parseGitHubSource("github.com/team/skills/blob/main/" + path);

it("checks the linked file before selecting the closest skill", async () => {
  const files = { ...check, "check/references/guide.md": Buffer.from("guide") };
  await expect(
    readGitHub(blob("SKILL.md"), undefined, async () => repository(files)),
  ).rejects.toThrow(/file.*SKILL.md/u);
  const result = await readGitHub(blob("check/references/guide.md"), undefined, async () =>
    repository(files),
  );
  expect(result.source.path).toBe("check");
  expect(result.skills).toMatchObject([{ path: "check", folder: { name: "check" } }]);
});

it("does not replace a removed skill with a descendant during updates", async () => {
  const preview = await readGitHub(tree, undefined, async () => repository(check));
  const child = { "check/new/SKILL.md": Buffer.from(markdown("new")) };
  await expect(
    readGitHub(preview.source, undefined, async () => repository(child)),
  ).rejects.toThrow(/no skill.*check/u);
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

it.each(["v4.3.1", "latest/may"])("reads the full release tag %s", async (tag) => {
  const link = parseGitHubSource("github.com/team/skills/releases/tag/" + tag);
  expect(link).toMatchObject({ ref: tag, path: "" });
  const preview = await readGitHub(link, undefined, async (url) => {
    expect(String(url)).toBe("https://codeload.github.com/team/skills/zip/" + tag);
    return repository(check);
  });
  expect(preview.commit).toBe(commit);
});

it("offers an exact source for each choice in a repository", async () => {
  const files = { ...check, "other/SKILL.md": Buffer.from(markdown("other")) };
  const preview = await readGitHub(source, undefined, async () => repository(files));
  const choice = preview.skills.find((item) => item.path === "check");
  if (!choice) {
    throw new Error("Missing check");
  }
  const result = await readGitHub(choice.source, preview.commit, async () => repository(files));
  expect(result.skills).toEqual([choice]);
  await expect(
    readGitHub(choice.source, undefined, async () =>
      repository({ "check/child/SKILL.md": Buffer.from(markdown("child")) }),
    ),
  ).rejects.toThrow(/no skill.*check/u);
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
