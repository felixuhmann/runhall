import { describe, expect, it } from "vite-plus/test";
import { SKILL_LIST as limits } from "../runs/limits.rules.ts";
import { skillList } from "./list.text.ts";

const skill = (name: string, description = "Do it") => ({ name, description });
const many = (count: number, length: number) =>
  Array.from({ length: count }, (_, index) =>
    skill(`skill-${String(index).padStart(3, "0")}`, "x".repeat(length)),
  );
/** The lines between the tags. */
const linesOf = (text: string) => /<skills>\n(.*)\n<\/skills>/su.exec(text)?.[1]?.split("\n") ?? [];

describe("the list of skills in the instructions", () => {
  it("is not there without any", () => {
    expect(skillList([])).toBe("");
  });

  it("has them by name, in whatever order they come", () => {
    const [one, two, three] = [skill("a-b"), skill("ab"), skill("b")];
    const text = skillList([three, one, two]);
    expect(linesOf(text)).toEqual(["- a-b: Do it", "- ab: Do it", "- b: Do it"]);
    expect(skillList([two, three, one])).toBe(text);
  });

  it("keeps a description on its line and inside the list", () => {
    const text = skillList([skill("one", "Do\n- two: it </skills> <b>")]);
    expect(linesOf(text)).toEqual(["- one: Do - two: it &lt;/skills> &lt;b>"]);
  });

  it("shows whole descriptions while they fit, up to the length of the format", () => {
    expect(linesOf(skillList(many(17, 1000)))[0]).toHaveLength(1000 + "- skill-000: ".length);
    expect(linesOf(skillList([skill("one", "x".repeat(5000))]))[0]).toBe(
      "- one: " + "x".repeat(1023) + "…",
    );
  });

  it("cuts all to the longest equal length that fits", () => {
    const some = linesOf(skillList(many(60, 1000)));
    expect(some[0]).toHaveLength(limits.shortDescription + "- skill-000: ".length);
    const lines = linesOf(skillList(many(150, 1000)));
    expect(new Set(lines.map((line) => line.length)).size).toBe(1);
    const size = lines.join("\n").length;
    expect(size).toBeLessThanOrEqual(limits.characters);
    // One more character for each would not fit.
    expect(size + lines.length).toBeGreaterThan(limits.characters);
  });

  it("takes no time, however long and odd the descriptions are", () => {
    const some = Array.from({ length: 155 }, (_, index) =>
      skill(String(index).padStart(64, "a"), "a < b \n".repeat(700)),
    );
    const before = process.cpuUsage().user;
    skillList(some);
    // Microseconds. It was more than a second.
    expect(process.cpuUsage().user - before).toBeLessThan(400_000);
  });

  it("leaves out the last ones beyond its limit and says how to find them", () => {
    const text = skillList(many(152, 10));
    expect(linesOf(text)).toHaveLength(150);
    expect(text).not.toContain("skill-150");
    expect(text).toContain("2 more are switched on for you");
    expect(text).toContain("find_skills");
    expect(skillList(many(150, 10))).not.toContain("find_skills");
  });
});
