import { describe, expect, it } from "vite-plus/test";
import { changeBy, lookupOf, resultOf } from "./lookup.ts";

const issue = { number: 12, key: "FOR-12", title: "Late [again]" };
const described = { ...issue, status: "todo", priority: "none", assignee: null, due: null };

const signed = { by: "Ana", at: "2027-01-05T09:00:00.000Z" };
const opened = {
  ...described,
  createdBy: "Ana",
  lastEdit: signed,
  text: "Send it.",
  comments: [
    { ...signed, id: "1", text: "Is it paid?" },
    { ...signed, id: "2", by: "Desk [1]", text: "Not yet.", replyTo: "1" },
  ],
};

const search = (output?: unknown) =>
  lookupOf({ toolName: "find_issues", input: { words: " late " } }, output);
const open = (output?: unknown) =>
  lookupOf({ toolName: "read_issue", input: { issue: "12" } }, output);

describe("a call about issues", () => {
  it("says what it looks for before it knows what it finds", () => {
    const found = { kind: "issues", query: "late" };
    expect(search()).toEqual({ ...found, found: null });
    expect(search({ issues: [described] })).toEqual({ ...found, found: 1 });
    expect(search("This contains characters that cannot be saved.")).toEqual({
      ...found,
      found: 0,
    });
    expect(lookupOf({ toolName: "find_issues", input: {} })).toEqual({
      kind: "issues",
      query: null,
      found: null,
    });
    expect(open()).toEqual({ kind: "issue", issue: null, isDone: false });
    expect(open(opened)).toEqual({
      kind: "issue",
      issue,
      isDone: true,
    });
    expect(open("There is no issue FOR-12.")).toEqual({ kind: "issue", issue: null, isDone: true });
  });

  it("shows people what it found, with a link to each", () => {
    const issues = [{ ...described, found: "The bank\nwaits." }, described];
    expect(resultOf({ issues })).toBe(
      "- [FOR-12 Late \\[again\\]](issue:12) The bank waits.\n- [FOR-12 Late \\[again\\]](issue:12) ",
    );
    expect(resultOf({ issues: [] })).toBe("It found no issues.");
    expect(resultOf(opened)).toBe(
      "Send it.\n\n**Ana**\n\nIs it paid?\n\n**Desk \\[1\\]**\n\nNot yet.",
    );
  });

  it("says what was saved, or why nothing was", () => {
    const text = "Changed FOR-12: status To do → Done.";
    expect(changeBy({ tool: "change_issue", output: { text, issue } })).toEqual({
      kind: "issue",
      did: "changed",
      text,
      issue,
    });
    expect(changeBy({ tool: "comment_on_issue", output: { text, issue } })).toMatchObject({
      did: "commented",
    });
    expect(changeBy({ tool: "create_issue", output: "Enter a title." })).toEqual({
      kind: "issue",
      did: "created",
      text: "Enter a title.",
      issue: null,
    });
  });
});
