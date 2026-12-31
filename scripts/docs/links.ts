// Every link in our Markdown leads to a file that exists, and to a heading that is there.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const withoutCode = (text: string) => text.replaceAll(/^```.*?^```/gmsu, "");

/** The anchors GitHub gives the headings of a file. */
function readAnchors(file: string) {
  const anchors = new Set<string>();
  for (const [, heading = ""] of withoutCode(readFileSync(file, "utf8")).matchAll(
    /^#{1,6} (.+)$/gmu,
  )) {
    const slug = heading
      .replaceAll(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
      .trim()
      .toLowerCase()
      .replaceAll(/[^\p{L}\p{N}_ -]/gu, "")
      .replaceAll(" ", "-");
    let anchor = slug;
    for (let count = 1; anchors.has(anchor); count += 1) {
      anchor = slug + "-" + count;
    }
    anchors.add(anchor);
  }
  return anchors;
}

const known = new Map<string, Set<string>>();
function anchorsOf(file: string) {
  const anchors = known.get(file) ?? readAnchors(file);
  known.set(file, anchors);
  return anchors;
}

const broken: Array<string> = [];
const files = execFileSync("git", ["ls-files", "*.md"], { encoding: "utf8" }).trim().split("\n");
for (const file of files) {
  for (const [, link = ""] of withoutCode(readFileSync(file, "utf8")).matchAll(
    /\]\(([^)\s]+)\)/gu,
  )) {
    if (/^[a-z]+:/u.test(link)) {
      continue;
    }
    const [path, anchor] = link.split("#");
    const target = path ? join(dirname(file), path) : file;
    if (
      !existsSync(target) ||
      (anchor && target.endsWith(".md") && !anchorsOf(target).has(anchor))
    ) {
      broken.push(file + " links to " + link);
    }
  }
}
if (broken.length > 0) {
  throw new Error("Broken links:\n" + broken.join("\n"));
}
