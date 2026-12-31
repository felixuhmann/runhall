import { zipSync } from "fflate";
import type { Zippable } from "fflate";
import type { GuardedFetchOptions } from "guarded-fetch";
import { expect, it } from "vite-plus/test";
import { readGitHub } from "./github.client.ts";
import { SKILL_LIMITS as limits } from "./limits.rules.ts";
import { parseGitHubSource } from "./sources.rules.ts";

const commit = "abc12345".repeat(5);
const source = {
  kind: "github",
  owner: "team",
  repo: "skills",
  ref: "HEAD",
  path: "",
  target: "tree",
} as const;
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
