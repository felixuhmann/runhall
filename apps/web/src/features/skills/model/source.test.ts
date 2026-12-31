import { expect, it } from "vite-plus/test";
import { gitHubLink } from "./source.ts";

it("links to a folder or a file at a commit", () => {
  const place = { owner: "acme", repo: "skills", path: "skills/weekly report" };
  expect(gitHubLink(place, "abc")).toBe(
    "https://github.com/acme/skills/tree/abc/skills/weekly%20report",
  );
  expect(gitHubLink({ ...place, path: "" }, "abc", "a#b.md")).toBe(
    "https://github.com/acme/skills/blob/abc/a%23b.md",
  );
});
