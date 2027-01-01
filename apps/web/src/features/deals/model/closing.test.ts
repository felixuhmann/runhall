import type { Winning } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import {
  followDeal,
  isWonAsSent,
  projectToSend,
  readWon,
  startOfWon,
  thenOf,
  wonFieldOf,
} from "./closing.ts";

const today = "2027-01-05";
const name = "Customer portal";
const saw = { once: 2_400_000, monthly: null, startsOn: null, endsOn: null, projectId: null };
const start = startOfWon(saw, name, today);

it("a won deal starts today and gets a project with its name, until someone says otherwise", () => {
  expect(start).toEqual({
    once: "24000",
    monthly: "",
    on: today,
    startsOn: today,
    endsOn: "",
    kind: "new",
    name,
    leadId: undefined,
    targetOn: null,
    knownId: null,
    withDescription: true,
    withLinks: true,
  });
  expect(startOfWon({ ...saw, projectId: "portal" }, name, today)).toMatchObject({
    kind: "known",
    knownId: "portal",
  });
});

describe("someone else changes the deal while it is won", () => {
  const now = { ...saw, once: 3_000_000, endsOn: "2027-12-31", projectId: "portal" };
  const follow = (typed: Partial<typeof start>) =>
    followDeal({ ...start, ...typed }, { saw, now, name, today });

  it("what nobody touched follows the deal", () => {
    expect(follow({})).toEqual({
      ...start,
      once: "30000",
      endsOn: "2027-12-31",
      kind: "known",
      knownId: "portal",
    });
  });
  it("what someone typed stays", () => {
    expect(follow({ once: "25000", on: "2027-01-04" })).toMatchObject({
      once: "25000",
      on: "2027-01-04",
      endsOn: "2027-12-31",
      kind: "known",
    });
  });
  it.each([
    { kind: "none" as const },
    { name: "Portal of Northstar" },
    { leadId: null },
    { targetOn: "2027-03-01" },
  ])("the project stays as a whole after %j", (typed) => {
    expect(follow(typed)).toMatchObject({ kind: "new", knownId: null, ...typed });
  });
});

describe("what is wrong before it is sent", () => {
  it.each([
    [{ once: "a lot", monthly: "-" }, ["once", "monthly"]],
    [{ on: "" }, ["on"]],
    [{ on: "2027-01-06" }, ["on"]],
    [{ kind: "known" as const }, ["form"]],
  ])("%j", (typed, fields) => {
    const read = readWon({ ...start, ...typed }, today);
    expect("problems" in read && Object.keys(read.problems)).toEqual(fields);
  });
  it("nothing, so the amounts are numbers", () => {
    expect(readWon({ ...start, monthly: "1800" }, today)).toEqual({
      amounts: { once: 2_400_000, monthly: 180_000 },
    });
  });
  it.each([
    [["endsOn"], "endsOn"],
    [["project", "name"], "name"],
    [["project", "id"], "form"],
    [[], "form"],
  ])("the contract complains about %j", (path, field) => {
    expect(wonFieldOf(path)).toBe(field);
  });
});

const send = (kind: typeof start.kind) =>
  projectToSend({ ...start, kind, knownId: "portal" }, { id: "new", leadId: "ana" });
it("only what belongs to the chosen kind of project is sent", () => {
  expect(send("new")).toEqual({
    kind: "new",
    id: "new",
    name,
    leadId: "ana",
    targetOn: null,
    withDescription: true,
    withLinks: true,
  });
  expect(send("known")).toEqual({ kind: "known", id: "portal", withLinks: true });
  expect(send("none")).toEqual({ kind: "none" });
});

it("a follow-up is done unless someone chooses, and needs a project to move to", () => {
  expect(thenOf("none")).toBe("done");
  expect(thenOf("new", "move")).toBe("move");
  expect(thenOf("none", "move")).toBe("leave");
});

it("an earlier try counts only when it won the same", () => {
  const sent: Winning = {
    to: "won",
    id: "request",
    on: today,
    once: 2_400_000,
    monthly: null,
    startsOn: today,
    endsOn: null,
    project: { kind: "known", id: "portal", withLinks: true },
    followUps: [],
    customerFrom: null,
    saw,
  };
  const made = {
    closedOn: today,
    once: 2_400_000,
    monthly: null,
    startsOn: today,
    endsOn: null,
    project: { id: "portal", name },
  };
  expect(isWonAsSent(made, sent)).toBe(true);
  expect(isWonAsSent(made, { ...sent, once: 2_500_000 })).toBe(false);
  expect(isWonAsSent(made, { ...sent, project: { kind: "none" } })).toBe(false);
});
