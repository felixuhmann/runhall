import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { test, expect } from "vite-plus/test";

test("the product catalog includes only reviewed stories", () => {
  const reviewed = readFileSync("docs/PRODUCT.md", "utf8");
  const catalog = readFileSync("docs/CATALOG.md", "utf8");
  const stories = readdirSync("docs/requirements").flatMap((file) => [
    ...readFileSync("docs/requirements/" + file, "utf8").matchAll(
      /^## ([A-Z]+-\d+) .+\n\n(Approved|Draft)/gmu,
    ),
  ]);
  expect(stories.length).toBeGreaterThan(0);
  for (const [, id, status] of stories) {
    expect(catalog).toContain("[" + id + " ");
    expect(reviewed.includes("[" + id + " ")).toBe(status === "Approved");
  }
});
test("all documentation links resolve in the checkout", () => {
  const broken = [];
  const walkthrough = readFileSync("design/Runhall.html", "utf8");
  const screens = new Set([...walkthrough.matchAll(/<template id="(s\d+)"/gu)].map(([, id]) => id));
  for (const file of readdirSync("docs", { recursive: true }).filter((path) =>
    path.endsWith(".md"),
  )) {
    const source = readFileSync("docs/" + file, "utf8");
    for (const [, link] of source.matchAll(/\]\(([^)]+)\)/gu)) {
      if (link.startsWith("https:")) {
        continue;
      }
      const [path, anchor] = link.split("#");
      const target = resolve("docs", dirname(file), path);
      if (!existsSync(target)) {
        broken.push(link);
        continue;
      }
      if (anchor && path.endsWith("design/Runhall.html")) {
        if (!screens.has(anchor)) {
          broken.push(link);
        }
      } else if (anchor) {
        const headings = [...readFileSync(target, "utf8").matchAll(/^#+ (.*)$/gmu)].map(([, s]) =>
          s
            .toLowerCase()
            .replaceAll(/[^a-z0-9 -]/gu, "")
            .replaceAll(" ", "-"),
        );
        if (!headings.includes(anchor)) {
          broken.push(link);
        }
      }
    }
  }
  expect(broken).toEqual([]);
});

test("every quality target names existing stories and has a unique ID", () => {
  const criteria = readFileSync("docs/NON_FUNCTIONAL.md", "utf8");
  const catalog = readFileSync("docs/CATALOG.md", "utf8");
  const sections = criteria.split(/^## NFR-/mu).slice(1);
  const seen = new Set();
  const linked = new Set();
  expect(sections.length).toBeGreaterThan(0);
  for (const section of sections) {
    const id = section.split(" ")[0];
    expect(id).toMatch(/^\d{2,}$/u);
    expect(seen.has(id)).toBe(false);
    seen.add(id);
    const refs = [...section.matchAll(/\[([A-Z]+-\d+)\]\((requirements\/[^)]+)\)/gu)];
    expect(refs.length, id).toBeGreaterThan(0);
    for (const [, story, path] of refs) {
      expect(catalog).toContain("[" + story + " ");
      expect(path).toContain("#" + story.toLowerCase() + "-");
      linked.add(story);
    }
  }
  for (const [, id] of catalog.matchAll(/^- \[(QUAL-\d+) /gmu)) {
    expect(linked.has(id), id).toBe(true);
  }
});
