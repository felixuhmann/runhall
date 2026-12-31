import { readdirSync, readFileSync, writeFileSync } from "node:fs";
const seen = new Set<string>();
type Story = { file: string; id: string; name: string; status: string; slug: string };
const stories: Array<Story> = [];
const priority = ["company-brain.md", "inbox.md", "team.md", "agents.md", "meetings.md"];
const files = readdirSync("docs/requirements").toSorted();
const prototype = readFileSync("docs/PROTOTYPE.md", "utf8");
for (const file of new Set([...priority, ...files])) {
  if (!file.endsWith(".md")) {
    continue;
  }
  const source = readFileSync("docs/requirements/" + file, "utf8");
  const [intro = "", ...blocks] = source.split(/^## /mu);
  if (!intro.includes("```mermaid") || !blocks.length) {
    throw new Error("Missing user flow or stories in " + file);
  }
  for (const block of blocks) {
    const header =
      /^([A-Z]+-\d+) (.+)\n\n(Draft|Approved) · (First|Next|Later) · \[Source\]\(\.\.\/meetings\/([\w/-]+\.md)#([\w-]+)\)/u.exec(
        block,
      );
    if (!header || !/^As .+, I want .+/mu.test(block) || !/^2\. /mu.test(block)) {
      throw new Error("Invalid story in " + file + " " + block.slice(0, 40));
    }
    const [, id = "", name = "", status = "", , note = "", anchor = ""] = header;
    if (seen.has(id)) {
      throw new Error("Duplicate " + id);
    }
    seen.add(id);
    if (
      !readFileSync("docs/meetings/" + note, "utf8").includes("## " + anchor.toUpperCase() + "\n")
    ) {
      throw new Error("Missing source for " + id);
    }
    const slug = (id + " " + name)
      .toLowerCase()
      .replaceAll(/[^a-z0-9 -]/gu, "")
      .replaceAll(" ", "-");
    stories.push({ file, id, name, status, slug });
  }
}
for (const approved of [false, true]) {
  const rows = stories.filter((item) => !approved || item.status === "Approved");
  const lines = approved
    ? [
        "# Approved product catalog",
        "",
        "Only stories explicitly approved with their acceptance criteria appear here. See [all proposals](CATALOG.md).",
      ]
    : [
        "# User story catalog",
        "",
        "[Product direction](DIRECTION.md) · [Review decisions](meetings/2026-12-25/decisions.md#requirements-review) · [Non-functional requirements](NON_FUNCTIONAL.md) · [Approved stories](PRODUCT.md) · [Find stories by prototype area](PROTOTYPE.md#find-requirements-by-prototype-area)",
        "",
        "The " +
          rows.length +
          " stories are grouped by feature. Open a story for its acceptance criteria and decision source. Choose Frames to see examples in the prototype and known coverage limits.",
      ];
  if (!rows.length) {
    lines.push("", "No stories have passed acceptance review yet.");
  }
  for (const file of new Set(rows.map((r) => r.file))) {
    const [heading = ""] = readFileSync("docs/requirements/" + file, "utf8").split("\n");
    const title = heading.slice(2);
    lines.push("", "## " + title, "");
    for (const item of rows.filter((r) => r.file === file)) {
      lines.push(
        "- [" +
          item.id +
          " " +
          item.name +
          "](requirements/" +
          file +
          "#" +
          item.slug +
          ") · " +
          item.status +
          (approved || !prototype.includes("### " + item.id + " ")
            ? ""
            : " · [Frames](PROTOTYPE.md#" + item.slug + ")"),
      );
    }
  }
  writeFileSync(approved ? "docs/PRODUCT.md" : "docs/CATALOG.md", lines.join("\n") + "\n");
}
