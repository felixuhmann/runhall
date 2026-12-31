// Every link in our Markdown leads to a file that exists, and to a heading that is there.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const withoutBlocks = (text: string) => text.replaceAll(/^```.*?^```/gmsu, "");
/** Code in a line ends with as many backticks as it began with, in the same paragraph. */
const withoutCode = (text: string) =>
  withoutBlocks(text).replaceAll(/(?<!`)(`+)(?!`)(?:(?!\n\n).)+?(?<!`)\1(?!`)/gsu, "");

/** The anchors GitHub gives the headings of a file. */
function readAnchors(file: string) {
  const anchors = new Set<string>();
  for (const [, heading = ""] of withoutBlocks(readFileSync(file, "utf8")).matchAll(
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
const files = execFileSync("git", ["ls-files", "-z", "*.md"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
for (const file of files) {
  for (const [, link = ""] of withoutCode(readFileSync(file, "utf8")).matchAll(
    // With or without a title behind it, as in [text](file.md "Title")
    /\]\(([^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/gu,
  )) {
    if (/^[a-z]+:/u.test(link)) {
      continue;
    }
    const [path, anchor] = link.split("#");
    const target = path ? join(dirname(file), decodeURIComponent(path)) : file;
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
