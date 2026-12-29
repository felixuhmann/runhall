import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import { endpoints } from "@company/shared";
import type {
  ChangeIssueInput,
  CreateIssueInput,
  GroupChange,
  Issue,
  IssueList,
  IssueSide,
  IssueStatus,
  RelationSide,
} from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  DAY,
  db,
  found,
  join,
  outcome,
  person,
  problem,
  stored,
  unrestricted,
  untilBlocked,
} from "./harness.ts";
import type { Person } from "./harness.ts";

const ROUNDS = Array.from({ length: 20 }, (_, round) => round);
const invalid = problem(400, "invalid");
const loop = problem(409, "issue_loop");
const elsewhere = problem(409, "changed_elsewhere");

let ana: Person;
let sam: Person;

beforeAll(async () => {
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

const at = (workspaceId: string, number: number) => ({ workspaceId, number: String(number) });
const draft = (input: Partial<CreateIssueInput> = {}): CreateIssueInput => ({
  id: randomUUID(),
  title: "Invoice",
  body: "",
  status: "todo",
  priority: "none",
  assigneeId: null,
  dueOn: null,
  labelIds: [],
  assignment: null,
  dealId: null,
  companyId: null,
  parent: null,
  ...input,
});
const send = (workspaceId: string, input: Partial<CreateIssueInput> = {}) =>
  ana.call(endpoints.createIssue, { workspaceId }, draft(input));

/** A workspace of Ana and Sam with this many issues. */
async function team(count: number) {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  for (const _ of Array.from({ length: count })) {
    await ana.ask(endpoints.createIssue, { workspaceId }, draft());
  }
  return workspaceId;
}

const read = (workspaceId: string, number: number) =>
  ana.ask(endpoints.issue, at(workspaceId, number), null);
const change = (
  workspaceId: string,
  number: number,
  input: ChangeIssueInput,
  editor: Person = ana,
) => editor.call(endpoints.changeIssue, at(workspaceId, number), input);
const saved = (workspaceId: string, number: number, input: ChangeIssueInput) =>
  ana.ask(endpoints.changeIssue, at(workspaceId, number), input);
const trash = (workspaceId: string, number: number) =>
  ana.ask(endpoints.trashIssue, at(workspaceId, number), null);
const restore = (workspaceId: string, number: number) =>
  ana.ask(endpoints.restoreIssue, at(workspaceId, number), null);
const list = (workspaceId: string, since: string | null = null) =>
  ana.ask(endpoints.issues, { workspaceId }, { since });

const under = (to: number | null, from: number | null = null): ChangeIssueInput => ({
  property: "parent",
  from,
  to,
});
const relate =
  (added: boolean) =>
  (side: RelationSide, other: number, seen: IssueStatus = "todo"): ChangeIssueInput => ({
    property: "relation",
    side,
    other,
    added,
    status: seen,
  });
const add = relate(true);
const remove = relate(false);
const status = (from: IssueStatus, to: IssueStatus): ChangeIssueInput => ({
  property: "status",
  from,
  to,
});

const drop = (part: GroupChange): ChangeIssueInput => ({
  property: "position",
  to: "5",
  change: part,
});

const sides = ({ relations }: Issue): Array<[IssueSide, number]> =>
  relations.map(({ side, issue }) => [side, issue.number]);
/** What the history says about other issues, such as `+blocks 3`. */
const history = ({ activity }: Issue) =>
  activity.flatMap((line) =>
    line.kind === "relation" ? [`${line.added ? "+" : "-"}${line.side} ${line.number}`] : [],
  );
const kinds = ({ activity }: Issue) => activity.map(({ kind }) => kind);
const inList = ({ issues }: IssueList, number: number) =>
  issues.find((issue) => issue.number === number);

/** Sends both while the workspace is held, so that they are decided one right after the other. */
async function atOnce(workspaceId: string, both: () => Array<Promise<Response>>) {
  const { waiting } = await inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
    const responses = Promise.all(both());
    await untilBlocked(tx, 2);
    return { waiting: responses };
  });
  return waiting;
}

const inTrashFor = (workspaceId: string, number: number, days: number) =>
  unrestricted((tx) =>
    tx.issue.updateMany({
      where: { workspaceId, number },
      data: { trashedAt: new Date(Date.now() - days * DAY) },
    }),
  );

describe("a parent", () => {
  it("is set, moved and taken away once each, and both issues say so", async () => {
    const workspaceId = await team(3);
    const child = await saved(workspaceId, 1, under(2));
    expect(child).toMatchObject({ parent: 2, pointsTo: [] });
    expect(sides(child)).toEqual([["parent", 2]]);
    await saved(workspaceId, 1, under(2));
    await expect(outcome(change(workspaceId, 1, under(3)))).resolves.toEqual(elsewhere);
    await saved(workspaceId, 1, under(3, 2));
    expect(sides(await read(workspaceId, 3))).toEqual([["child", 1]]);
    await saved(workspaceId, 1, under(null, 3));
    await saved(workspaceId, 1, under(null, 3));

    const issues = [1, 2, 3].map((number) => read(workspaceId, number));
    const [one, two, three] = await Promise.all(issues);
    expect(history(one!)).toEqual(["+parent 2", "-parent 2", "+parent 3", "-parent 3"]);
    expect(history(two!)).toEqual(["+child 1", "-child 1"]);
    expect(history(three!)).toEqual(["+child 1", "-child 1"]);
    expect([one, two, three].flatMap((issue) => sides(issue!))).toEqual([]);
  });

  it("has to be there and is never the issue itself", async () => {
    const workspaceId = await team(2);
    await trash(workspaceId, 2);
    await expect(outcome(change(workspaceId, 1, under(1)))).resolves.toEqual(loop);
    await expect(outcome(change(workspaceId, 1, under(2)))).resolves.toEqual(invalid);
    await expect(outcome(change(workspaceId, 1, under(9)))).resolves.toEqual(invalid);
    expect(history(await read(workspaceId, 1))).toEqual([]);
  });

  it("changes no status when it or its sub-issues close", async () => {
    const workspaceId = await team(2);
    await saved(workspaceId, 2, under(1));
    await saved(workspaceId, 1, status("todo", "done"));
    const child = await read(workspaceId, 2);
    expect(child.status).toBe("todo");
    expect(kinds(child)).toEqual(["created", "relation"]);

    await saved(workspaceId, 1, status("done", "todo"));
    await saved(workspaceId, 2, status("todo", "done"));
    const parent = await read(workspaceId, 1);
    expect(parent.status).toBe("todo");
    expect(kinds(parent)).toEqual(["created", "relation", "status", "status"]);
  });
});

describe("a new sub-issue", () => {
  it("appears once for a repeated request, also when its parent went to Trash since", async () => {
    const workspaceId = await team(1);
    const input = { id: randomUUID(), parent: 1, priority: "high" } as const;
    const responses = await Promise.all([send(workspaceId, input), send(workspaceId, input)]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const child = await read(workspaceId, 2);
    expect(child).toMatchObject({ parent: 1, priority: "high" });
    expect(history(child)).toEqual(["+parent 1"]);
    expect(history(await read(workspaceId, 1))).toEqual(["+child 2"]);

    await trash(workspaceId, 1);
    expect((await send(workspaceId, input)).status).toBe(200);
    await expect(outcome(send(workspaceId, { parent: 1 }))).resolves.toEqual(invalid);
    await expect(outcome(send(workspaceId, { parent: 9 }))).resolves.toEqual(invalid);
    await expect(ana.ask(endpoints.createIssue, { workspaceId }, draft())).resolves.toMatchObject({
      number: 3,
      parent: null,
    });
  });

  it("waits for its parent without holding up other new issues", async () => {
    const workspaceId = await team(1);
    const { waiting } = await inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
      await tx.$queryRaw`
        SELECT 1 FROM "issue" WHERE "workspace_id" = ${workspaceId}::uuid AND "number" = 1 FOR UPDATE`;
      const child = send(workspaceId, { parent: 1 });
      await untilBlocked(tx, 1);
      expect((await send(workspaceId)).status).toBe(200);
      return { waiting: child };
    });
    expect((await waiting).status).toBe(200);
    await expect(read(workspaceId, 3)).resolves.toMatchObject({ parent: 1 });
  });

  it("never waits crosswise for its parent and the counter, 20 times", async () => {
    const workspaceId = await team(3);
    for (const round of ROUNDS) {
      const isBlocked = round % 2 === 1;
      const responses = await Promise.all([
        send(workspaceId, { parent: 1 }),
        send(workspaceId, { parent: 2 }),
        send(workspaceId),
        change(workspaceId, 1, isBlocked ? remove("blocks", 2) : add("blocks", 2)),
        change(workspaceId, 2, isBlocked ? under(null, 3) : under(3)),
        change(workspaceId, 1, { property: "due", from: null, to: null }),
      ]);
      expect(responses.map((response) => response.status)).toEqual(
        ROUNDS.slice(0, 6).map(() => 200),
      );
    }
  });
});

describe("a loop", () => {
  it("is refused at any depth", async () => {
    const workspaceId = await team(4);
    await saved(workspaceId, 2, under(1));
    await saved(workspaceId, 3, under(2));
    await expect(outcome(change(workspaceId, 1, under(3)))).resolves.toEqual(loop);
    for (const side of ["blocks", "related", "duplicate_of"] as const) {
      await expect(outcome(change(workspaceId, 4, add(side, 4)))).resolves.toEqual(loop);
    }
    await saved(workspaceId, 1, add("blocks", 2));
    await saved(workspaceId, 3, add("blocked_by", 2));
    await expect(outcome(change(workspaceId, 3, add("blocks", 1)))).resolves.toEqual(loop);
    await expect(outcome(change(workspaceId, 1, add("blocked_by", 3)))).resolves.toEqual(loop);
    // Each kind stands for itself. A sub-issue can block its parent.
    await saved(workspaceId, 4, under(1));
    await saved(workspaceId, 4, add("blocks", 1));
    await saved(workspaceId, 1, add("related", 4));
  });

  it("of two duplicates is refused and changes no status", async () => {
    const workspaceId = await team(2);
    await saved(workspaceId, 1, add("duplicate_of", 2));
    await expect(outcome(change(workspaceId, 2, add("duplicate_of", 1)))).resolves.toEqual(loop);
    const original = await read(workspaceId, 2);
    expect(original.status).toBe("todo");
    expect(history(original)).toEqual(["+duplicated_by 1"]);
  });

  it("is closed by one of two people at once, never by both", async () => {
    const workspaceId = await team(2);
    const responses = await atOnce(workspaceId, () => [
      change(workspaceId, 1, under(2)),
      change(workspaceId, 2, under(1), sam),
    ]);
    expect(new Set(responses.map((response) => response.status))).toEqual(new Set([200, 409]));
    expect((await stored(workspaceId)).relations).toHaveLength(1);
  });

  it.each(["parent", "blocks", "duplicate"] as const)(
    "of %s is not closed by two changes that share no issue",
    async (kind) => {
      const workspaceId = await team(4);
      const point = {
        parent: under,
        blocks: (other: number) => add("blocks", other),
        duplicate: (other: number) => add("duplicate_of", other),
      }[kind];
      await saved(workspaceId, 1, point(2));
      await saved(workspaceId, 3, point(4));
      const responses = await atOnce(workspaceId, () => [
        change(workspaceId, 2, point(3)),
        change(workspaceId, 4, point(1), sam),
      ]);
      const statuses = responses.map((response) => response.status);
      expect(new Set(statuses)).toEqual(new Set([200, 409]));
      const refused = responses.find((response) => response.status === 409);
      await expect(refused?.json()).resolves.toEqual({ error: "issue_loop" });

      expect((await stored(workspaceId)).relations).toHaveLength(3);
      const [loser, wanted] = statuses[0] === 409 ? [2, 3] : [4, 1];
      const issue = await read(workspaceId, loser);
      expect(issue.status).toBe("todo");
      expect(history(issue)).toHaveLength(1);
      expect(history(await read(workspaceId, wanted))).toHaveLength(1);
    },
  );

  it("is refused through an issue in Trash, but not once its 30 days are over", async () => {
    const workspaceId = await team(3);
    await saved(workspaceId, 1, under(2));
    await saved(workspaceId, 2, under(3));
    await inTrashFor(workspaceId, 2, 29.99);
    await expect(outcome(change(workspaceId, 3, under(1)))).resolves.toEqual(loop);
    await inTrashFor(workspaceId, 2, 30.01);
    await saved(workspaceId, 3, under(1));
    // The other one is gone, and only this side can still say so.
    await saved(workspaceId, 1, under(null, 2));
    expect(history(await read(workspaceId, 1))).toEqual(["+parent 2", "+child 3", "-parent 2"]);
  });
});

describe("a relation", () => {
  it("is one for both issues, whoever adds or removes it", async () => {
    const workspaceId = await team(2);
    await saved(workspaceId, 1, add("blocks", 2));
    await saved(workspaceId, 2, add("blocked_by", 1));
    const responses = await atOnce(workspaceId, () => [
      change(workspaceId, 1, add("related", 2)),
      change(workspaceId, 2, add("related", 1), sam),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const [one, two] = [await read(workspaceId, 1), await read(workspaceId, 2)];
    expect(sides(one)).toEqual([
      ["blocks", 2],
      ["related", 2],
    ]);
    expect(sides(two)).toEqual([
      ["blocked_by", 1],
      ["related", 1],
    ]);
    expect(two.relations[0]?.issue).toEqual({
      id: one.id,
      number: 1,
      title: "Invoice",
      status: "todo",
      assignee: null,
    });

    await saved(workspaceId, 2, remove("blocked_by", 1));
    await saved(workspaceId, 1, remove("blocks", 2));
    const after = await read(workspaceId, 1);
    // A late “remove Blocks” leaves the other relation of the two.
    expect(sides(after)).toEqual([["related", 2]]);
    expect(history(after)).toEqual(["+blocks 2", "+related 2", "-blocks 2"]);
    expect(history(await read(workspaceId, 2))).toEqual([
      "+blocked_by 1",
      "+related 1",
      "-blocked_by 1",
    ]);
  });

  it("only leads to an issue of its own workspace that is not in Trash", async () => {
    const workspaceId = await team(2);
    const other = await team(3);
    await trash(workspaceId, 2);
    for (const side of ["blocks", "blocked_by", "related", "duplicate_of"] as const) {
      for (const number of [2, 3]) {
        await expect(outcome(change(workspaceId, 1, add(side, number)))).resolves.toEqual(invalid);
      }
    }
    await expect(read(workspaceId, 1)).resolves.toMatchObject({ status: "todo", relations: [] });
    expect(history(await read(other, 3))).toEqual([]);
  });

  it("reaches the list through the issue that points", async () => {
    const workspaceId = await team(3);
    const before = await list(workspaceId);
    await saved(workspaceId, 3, add("blocked_by", 2));
    await saved(workspaceId, 1, under(3));
    const during = await list(workspaceId, before.cursor);
    expect(inList(during, 2)?.pointsTo).toEqual([{ kind: "blocks", number: 3 }]);
    expect(inList(during, 1)?.parent).toBe(3);
    await saved(workspaceId, 3, remove("blocked_by", 2));
    await saved(workspaceId, 1, under(null, 3));
    const after = await list(workspaceId, during.cursor);
    expect(inList(after, 2)?.pointsTo).toEqual([]);
    expect(inList(after, 1)?.parent).toBeNull();
    // No version of the text came from it.
    await expect(read(workspaceId, 2)).resolves.toMatchObject({ revision: 1 });
  });

  it("leaves a blocked issue as it is when its blocker closes", async () => {
    const workspaceId = await team(3);
    await saved(workspaceId, 2, add("blocks", 3));
    const before = await list(workspaceId);
    await saved(workspaceId, 2, status("todo", "done"));
    const after = await list(workspaceId, before.cursor);
    expect(inList(after, 2)).toMatchObject({
      status: "done",
      pointsTo: [{ kind: "blocks", number: 3 }],
    });
    const blocked = await read(workspaceId, 3);
    expect(blocked.status).toBe("todo");
    expect(kinds(blocked)).toEqual(["created", "relation"]);
    expect(blocked.relations).toMatchObject([{ side: "blocked_by", issue: { status: "done" } }]);
  });

  it("is out of sight while one end is in Trash, and back after it is restored", async () => {
    const workspaceId = await team(4);
    await saved(workspaceId, 1, under(2));
    await saved(workspaceId, 1, add("blocks", 3));
    await saved(workspaceId, 4, under(1));
    const before = await read(workspaceId, 1);
    for (const number of [2, 3, 4]) {
      await trash(workspaceId, number);
    }
    const during = await read(workspaceId, 1);
    expect(during).toMatchObject({
      relations: [],
      parent: 2,
      pointsTo: [{ kind: "blocks", number: 3 }],
    });
    expect((await list(workspaceId)).issues.map(({ number }) => number)).toEqual([1]);
    for (const number of [2, 3, 4]) {
      await restore(workspaceId, number);
    }
    await expect(read(workspaceId, 1)).resolves.toEqual(before);
  });

  it("goes with a purged issue and leaves the other one", async () => {
    const workspaceId = await team(3);
    await saved(workspaceId, 1, under(2));
    await saved(workspaceId, 3, add("duplicate_of", 2));
    await inTrashFor(workspaceId, 2, 30.01);
    await db.$queryRaw`SELECT purge_expired_issues()::text`;
    expect((await stored(workspaceId)).relations).toEqual([]);
    const issue = await read(workspaceId, 1);
    expect(issue).toMatchObject({ parent: null, relations: [] });
    expect(history(issue)).toEqual(["+parent 2"]);
    await expect(read(workspaceId, 3)).resolves.toMatchObject({
      status: "duplicate",
      pointsTo: [],
    });
  });
});

describe("a duplicate", () => {
  it("closes with its original, and loses it when it opens again", async () => {
    const workspaceId = await team(3);
    const duplicate = await saved(workspaceId, 1, add("duplicate_of", 2));
    expect(duplicate.status).toBe("duplicate");
    expect(kinds(duplicate)).toEqual(["created", "status", "relation"]);
    await saved(workspaceId, 1, add("duplicate_of", 2));
    await expect(outcome(change(workspaceId, 1, add("duplicate_of", 3)))).resolves.toEqual(
      elsewhere,
    );

    const open = await saved(workspaceId, 1, status("duplicate", "todo"));
    expect(open).toMatchObject({ status: "todo", pointsTo: [], relations: [] });
    expect(history(open)).toEqual(["+duplicate_of 2", "-duplicate_of 2"]);
    const original = await read(workspaceId, 2);
    expect(original.status).toBe("todo");
    expect(history(original)).toEqual(["+duplicated_by 1", "-duplicated_by 1"]);
  });

  it("loses its original however its status changes", async () => {
    const workspaceId = await team(3);
    await saved(workspaceId, 1, add("duplicate_of", 2));
    const late = change(workspaceId, 1, drop({ property: "status", from: "todo", to: "done" }));
    await expect(outcome(late)).resolves.toEqual(elsewhere);
    expect(await read(workspaceId, 1)).toMatchObject({
      position: null,
      pointsTo: [{ kind: "duplicate", number: 2 }],
    });
    await saved(workspaceId, 1, drop({ property: "priority", from: "none", to: "high" }));
    expect(sides(await read(workspaceId, 1))).toEqual([["duplicate_of", 2]]);
    const opened = await saved(
      workspaceId,
      1,
      drop({ property: "status", from: "duplicate", to: "in_review" }),
    );
    expect(opened).toMatchObject({ status: "in_review", position: "5", pointsTo: [] });
    expect(history(opened)).toEqual(["+duplicate_of 2", "-duplicate_of 2"]);
    expect(history(await read(workspaceId, 2))).toEqual(["+duplicated_by 1", "-duplicated_by 1"]);
    // Dropped on Duplicate it closes without an original, as with the status.
    await expect(
      saved(workspaceId, 3, drop({ property: "status", from: "todo", to: "duplicate" })),
    ).resolves.toMatchObject({ status: "duplicate", position: "5", pointsTo: [] });
  });

  it("stays closed without an original", async () => {
    const workspaceId = await team(2);
    await saved(workspaceId, 1, add("duplicate_of", 2));
    const alone = await saved(workspaceId, 1, remove("duplicate_of", 2));
    expect(alone).toMatchObject({ status: "duplicate", pointsTo: [] });
    await saved(workspaceId, 1, add("duplicate_of", 2, "duplicate"));
    expect(kinds(await read(workspaceId, 1))).toEqual([
      "created",
      "status",
      "relation",
      "relation",
      "relation",
    ]);
    await expect(saved(workspaceId, 2, status("todo", "duplicate"))).resolves.toMatchObject({
      status: "duplicate",
      pointsTo: [],
    });
  });

  it("takes its assignee away on reopening when they left, and is news when it closes", async () => {
    const workspaceId = await team(2);
    await saved(workspaceId, 1, { property: "assignee", from: null, to: sam.id });
    await saved(workspaceId, 1, add("duplicate_of", 2));
    const { issues } = await sam.ask(endpoints.inbox, { workspaceId }, null);
    expect(issues.flatMap(({ items }) => items.map(({ kind }) => kind))).toContain("closed");

    await ana.ask(endpoints.removeMember, { workspaceId, userId: sam.id }, null);
    const open = await saved(workspaceId, 1, status("duplicate", "todo"));
    expect(open).toMatchObject({ assignee: null, pointsTo: [] });
  });

  it("has one original when two people choose at once", async () => {
    const workspaceId = await team(3);
    const responses = await atOnce(workspaceId, () => [
      change(workspaceId, 1, add("duplicate_of", 2)),
      change(workspaceId, 1, add("duplicate_of", 3), sam),
    ]);
    expect(new Set(responses.map((response) => response.status))).toEqual(new Set([200, 409]));
    const issue = await read(workspaceId, 1);
    expect(issue.pointsTo).toHaveLength(1);
    expect(kinds(issue)).toEqual(["created", "status", "relation"]);
  });

  it("saves nothing over a newer status, and a repeated request still succeeds", async () => {
    const workspaceId = await team(2);
    await saved(workspaceId, 1, status("todo", "done"));
    const before = await read(workspaceId, 1);
    await expect(outcome(change(workspaceId, 1, add("duplicate_of", 2)))).resolves.toEqual(
      elsewhere,
    );
    await expect(read(workspaceId, 1)).resolves.toEqual(before);
    for (const _ of ["the first", "again after a lost answer"]) {
      await saved(workspaceId, 1, add("duplicate_of", 2, "done"));
    }
    expect(kinds(await read(workspaceId, 1))).toEqual(["created", "status", "status", "relation"]);
  });

  it("never keeps an original without its status when two people change both, 20 times", async () => {
    const workspaceId = await team(3);
    for (const round of ROUNDS) {
      await saved(workspaceId, 1, status("todo", "duplicate"));
      if (round % 2 === 0) {
        await saved(workspaceId, 1, add("duplicate_of", 2, "duplicate"));
      }
      const answers = await Promise.all([
        change(workspaceId, 1, status("duplicate", "todo")),
        change(workspaceId, 1, remove("duplicate_of", 2), sam),
        change(workspaceId, 1, add("duplicate_of", 3, "duplicate"), sam),
      ]);
      expect(answers.map((response) => response.status)).toEqual([
        200,
        200,
        expect.toSatisfy((code: number) => code === 200 || code === 409),
      ]);
      await expect(read(workspaceId, 1)).resolves.toMatchObject({ status: "todo", pointsTo: [] });
    }
    expect((await stored(workspaceId)).relations).toEqual([]);
  });

  it("opens and closes while someone else’s change is on its way", async () => {
    const workspaceId = await team(3);
    await saved(workspaceId, 1, add("duplicate_of", 2));
    const { waiting } = await inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
      await tx.$queryRaw`
        SELECT 1 FROM "issue" WHERE "workspace_id" = ${workspaceId}::uuid AND "number" = 3 FOR UPDATE`;
      const other = change(workspaceId, 3, status("todo", "done"));
      await untilBlocked(tx, 1);
      await saved(workspaceId, 1, status("duplicate", "todo"));
      await saved(workspaceId, 1, status("todo", "duplicate"));
      return { waiting: other };
    });
    expect((await waiting).status).toBe(200);
  });
});
