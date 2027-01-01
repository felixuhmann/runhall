import { describe, expect, it } from "vite-plus/test";
import { accessWith, describeReads, isSameRoles } from "./roles.ts";

const [jay, alex] = ["jay", "alex"];
const role = (name: string, memberIds: Array<string>, unrestricted = false) => ({
  id: name.toLowerCase(),
  name,
  unrestricted,
  memberIds,
});
const finance = role("Finance", [jay]);
const legal = role("Legal", []);
const everything = role("Everything", [alex], true);
const roles = [finance, legal, everything];
const member = (userId: string) => ({ userId, isOwner: false, isAdmin: false });

describe("what the roles of a public agent mean for someone", () => {
  it("lets them use it with every role it reads with, or when they read every page", () => {
    const reads = { reads: ["finance", "legal"], edits: [] };
    expect(accessWith(reads, roles, member(jay)).missing).toEqual([legal]);
    expect(accessWith(reads, roles, member(alex)).missing).toEqual([]);
    expect(accessWith(reads, roles, { ...member("mira"), isOwner: true }).missing).toEqual([]);
    expect(accessWith({ reads: [], edits: [] }, roles, member("nia")).missing).toEqual([]);
  });

  it("is out of reach for someone who can neither use nor change it", () => {
    const reads = { reads: ["legal"], edits: [] };
    expect(accessWith(reads, roles, member(jay)).isOutOfReach).toBe(true);
    expect(accessWith({ ...reads, edits: ["finance"] }, roles, member(jay)).isOutOfReach).toBe(
      false,
    );
    expect(accessWith({ reads: [], edits: [] }, roles, member(jay)).isOutOfReach).toBe(false);
  });

  it("lets admins and people in a role that edits it change it, and nobody else", () => {
    const edits = { reads: [], edits: ["finance"] };
    expect(accessWith(edits, roles, member(jay))).toMatchObject({ canEdit: true, mine: [finance] });
    expect(accessWith(edits, roles, member(alex)).canEdit).toBe(false);
    expect(accessWith(edits, roles, { ...member(alex), isAdmin: true }).canEdit).toBe(true);
  });
});

it.each([
  [[], "It reads the pages that are open to everyone, and no others. Everyone in Forma can use it"],
  [[finance], "those open to Finance. People in Finance can use it"],
  [[finance, legal], "People who are in all of Finance and Legal can use it"],
  [[finance, everything], "It reads every page of Forma, because Everything does."],
])("says in plain words what an agent with %j reads", (reads, text) => {
  expect(describeReads(reads, "Forma")).toContain(text);
});

it("compares roles whatever their order", () => {
  const one = { reads: ["a", "b"], edits: [] };
  expect(isSameRoles(one, { reads: ["b", "a"], edits: [] })).toBe(true);
  expect(isSameRoles(one, { reads: ["a"], edits: ["b"] })).toBe(false);
});
