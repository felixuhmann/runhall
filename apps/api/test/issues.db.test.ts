import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import { endpoints } from "@company/shared";
import type { ChangeIssueInput, CreateIssueInput, IssueActivity } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  db,
  env,
  found,
  join,
  later,
  outcome,
  person,
  problem,
  startApp,
  unrestricted,
  untilBlocked,
} from "./harness.ts";
import type { Person } from "./harness.ts";

const ROUNDS = Array.from({ length: 20 }, (_, round) => round);

let ana: Person;
let sam: Person;

beforeAll(async () => {
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  return workspaceId;
}

const draft = (input: Partial<CreateIssueInput> = {}): CreateIssueInput => ({
  id: randomUUID(),
  title: "Invoice",
  body: "Send it.",
  status: "todo",
  priority: "none",
  assigneeId: null,
  dueOn: null,
  parent: null,
  labelIds: [],
  assignment: null,
  dealId: null,
  companyId: null,
  ...input,
});
const send = (author: Person, workspaceId: string, input: Partial<CreateIssueInput> = {}) =>
  author.call(endpoints.createIssue, { workspaceId }, draft(input));
const add = (author: Person, workspaceId: string, input: Partial<CreateIssueInput> = {}) =>
  author.ask(endpoints.createIssue, { workspaceId }, draft(input));

const at = (workspaceId: string, number: number) => ({ workspaceId, number: String(number) });
const read = (reader: Person, workspaceId: string, number: number) =>
  reader.ask(endpoints.issue, at(workspaceId, number), null);
const change = (editor: Person, workspaceId: string, number: number, input: ChangeIssueInput) =>
  editor.call(endpoints.changeIssue, at(workspaceId, number), input);
const trash = (editor: Person, workspaceId: string, number: number) =>
  editor.ask(endpoints.trashIssue, at(workspaceId, number), null);
const list = (reader: Person, workspaceId: string, since: string | null = null) =>
  reader.ask(endpoints.issues, { workspaceId }, { since });
const remove = (actor: Person, workspaceId: string, target: Person) =>
  actor.call(endpoints.removeMember, { workspaceId, userId: target.id }, null);

const priority = (from: "none" | "high", to: "high" | "low"): ChangeIssueInput => ({
  property: "priority",
  from,
  to,
});
const said = (activity: Array<IssueActivity>) =>
  activity.map(({ at: _, thread: _thread, by, ...line }) => ({ ...line, by: by.name }));

const holdIssue = <T>(workspaceId: string, number: number, during: () => Promise<T>) =>
  inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
    await tx.$queryRaw`
      SELECT 1 FROM "issue" WHERE "workspace_id" = ${workspaceId}::uuid AND "number" = ${number} FOR UPDATE`;
    const waiting = during();
    await untilBlocked(tx, 2);
    return { waiting };
  });

describe("numbers", () => {
  it("20 issues created at once without a gap or a double", async () => {
    const workspaceId = await team();
    const inputs = ROUNDS.map((round) => ({ id: randomUUID(), title: `Issue ${round}` }));
    const twice = inputs[7]!;
    const responses = await Promise.all([
      ...inputs.map((input, round) => send(round % 2 === 0 ? ana : sam, workspaceId, input)),
      send(ana, workspaceId, twice),
      send(ana, workspaceId, { assigneeId: randomUUID() }),
    ]);
    expect(responses.map(({ status }) => status)).toEqual([...ROUNDS.map(() => 200), 200, 400]);
    const { issues } = await list(ana, workspaceId);
    expect(issues.map(({ number }) => number)).toEqual(ROUNDS.map((round) => 20 - round));
    expect(new Set(issues.map(({ id }) => id))).toEqual(new Set(inputs.map(({ id }) => id)));

    await expect(add(ana, workspaceId)).resolves.toMatchObject({ number: 21 });
  });

  it("to those who wait in the order in which they came", async () => {
    const workspaceId = await team();
    await add(ana, workspaceId);
    const { waiting } = await inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
      await tx.$queryRaw`
        SELECT 1 FROM "issue_counter" WHERE "workspace_id" = ${workspaceId}::uuid FOR UPDATE`;
      const all: Array<ReturnType<typeof add>> = [];
      for (const round of ROUNDS.slice(0, 8)) {
        all.push(add(ana, workspaceId, { title: `Issue ${round}` }));
        await untilBlocked(tx, round + 1);
      }
      return { waiting: Promise.all(all) };
    });
    expect((await waiting).map(({ number }) => number)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("the same issue once when two requests wait for each other", async () => {
    const workspaceId = await team();
    await add(ana, workspaceId);
    const input = draft();
    const { waiting } = await inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
      await tx.$queryRaw`
        SELECT 1 FROM "issue_counter" WHERE "workspace_id" = ${workspaceId}::uuid FOR UPDATE`;
      const both = Promise.all([send(ana, workspaceId, input), send(ana, workspaceId, input)]);
      await untilBlocked(tx, 2);
      return { waiting: both };
    });
    const [first, second] = await waiting;
    expect([first.status, second.status]).toEqual([200, 200]);
    await expect(first.json()).resolves.toEqual(await second.json());
    expect((await list(ana, workspaceId)).issues).toHaveLength(2);
  });

  it("answers a repeated request with the issue as it is now", async () => {
    const workspaceId = await team();
    const input = draft({ assigneeId: sam.id });
    const { number } = await add(ana, workspaceId, input);
    await change(ana, workspaceId, number, priority("none", "high"));
    await expect(add(ana, workspaceId, input)).resolves.toMatchObject({ number, priority: "high" });
    await remove(ana, workspaceId, sam);
    await expect(add(ana, workspaceId, input)).resolves.toMatchObject({ number, assignee: null });
    await trash(ana, workspaceId, number);
    await expect(outcome(send(ana, workspaceId, input))).resolves.toEqual(
      problem(409, "already_created"),
    );
  });
});

describe("a property", () => {
  it("keeps the first of two changes and says so once", async () => {
    const workspaceId = await team();
    const { number } = await add(ana, workspaceId);
    const first = await change(ana, workspaceId, number, priority("none", "high"));
    expect(first.status).toBe(200);
    await expect(
      outcome(change(sam, workspaceId, number, priority("none", "low"))),
    ).resolves.toEqual(problem(409, "changed_elsewhere"));
    expect((await change(ana, workspaceId, number, priority("none", "high"))).status).toBe(200);

    const { priority: now, activity } = await read(sam, workspaceId, number);
    expect(now).toBe("high");
    expect(said(activity)).toEqual([
      { kind: "created", by: "Ana" },
      { kind: "priority", from: "none", to: "high", by: "Ana" },
    ]);
  });

  it("takes one of two changes that wait for each other", async () => {
    const workspaceId = await team();
    const { number } = await add(ana, workspaceId);
    const { waiting } = await holdIssue(workspaceId, number, () =>
      Promise.all([
        change(ana, workspaceId, number, priority("none", "high")),
        change(sam, workspaceId, number, priority("none", "low")),
      ]),
    );
    const statuses = (await waiting).map(({ status }) => status);
    expect(statuses.toSorted((one, other) => one - other)).toEqual([200, 409]);
    const { priority: now, activity } = await read(ana, workspaceId, number);
    const isAna = statuses[0] === 200;
    expect(now).toBe(isAna ? "high" : "low");
    expect(said(activity).slice(1)).toEqual([
      { kind: "priority", from: "none", to: now, by: isAna ? "Ana" : "Sam" },
    ]);
  });

  it("takes one of two changes at once, 20 times", async () => {
    const workspaceId = await team();
    for (const _ of ROUNDS) {
      const { number } = await add(ana, workspaceId);
      const responses = await Promise.all([
        change(ana, workspaceId, number, priority("none", "high")),
        change(sam, workspaceId, number, priority("none", "low")),
      ]);
      const statuses = responses.map(({ status }) => status);
      expect(statuses.toSorted((one, other) => one - other)).toEqual([200, 409]);
      const issue = await read(ana, workspaceId, number);
      expect(issue.priority).toBe(statuses[0] === 200 ? "high" : "low");
      expect(issue.activity).toHaveLength(2);
    }
  });

  it("is saved together with a change to another one, 20 times", async () => {
    const workspaceId = await team();
    for (const _ of ROUNDS) {
      const { number } = await add(ana, workspaceId);
      const responses = await Promise.all([
        change(ana, workspaceId, number, priority("none", "high")),
        change(sam, workspaceId, number, { property: "due", from: null, to: "2027-01-05" }),
      ]);
      expect(responses.map(({ status }) => status)).toEqual([200, 200]);
      const issue = await read(ana, workspaceId, number);
      expect(issue).toMatchObject({ priority: "high", dueOn: "2027-01-05" });
      expect(issue.activity).toHaveLength(3);
    }
  });

  it("takes only members as assignees", async () => {
    const workspaceId = await team();
    const stranger = await person("Stranger");
    const { number } = await add(ana, workspaceId);
    await expect(
      outcome(
        change(ana, workspaceId, number, { property: "assignee", from: null, to: stranger.id }),
      ),
    ).resolves.toEqual(problem(400, "invalid"));
    await change(ana, workspaceId, number, { property: "assignee", from: null, to: sam.id });
    await expect(read(ana, workspaceId, number)).resolves.toMatchObject({
      assignee: { userId: sam.id, name: "Sam" },
    });
  });
});

describe("another workspace", () => {
  it("does not find an issue by its number or its ID", async () => {
    const [forma, juniper] = [await team(), await found(ana, "Juniper")];
    const issue = await add(ana, forma);
    const there = at(juniper, issue.number);
    const missing = problem(404, "not_found");
    for (const answer of [
      ana.call(endpoints.issue, there, null),
      ana.call(endpoints.changeIssue, there, priority("none", "high")),
      ana.call(endpoints.saveIssueText, there, { title: "Taken", body: "", baseRevision: 1 }),
      ana.call(endpoints.trashIssue, there, null),
      ana.call(endpoints.restoreIssue, there, null),
    ]) {
      await expect(outcome(answer)).resolves.toEqual(missing);
    }
    await expect(list(ana, juniper)).resolves.toMatchObject({ issues: [], gone: [] });
    await expect(list(ana, juniper, "0")).resolves.toMatchObject({ issues: [], gone: [] });

    // The same ID there is an issue of its own.
    const other = await add(ana, juniper, { id: issue.id, title: "Other" });
    expect(other).toMatchObject({ number: 1, title: "Other" });
    await expect(read(ana, forma, issue.number)).resolves.toEqual(issue);

    await trash(ana, forma, issue.number);
    await expect(ana.ask(endpoints.trashedIssues, { workspaceId: juniper }, null)).resolves.toEqual(
      [],
    );
    await expect(read(ana, juniper, 1)).resolves.toEqual(other);
  });
});

const assign = (editor: Person, workspaceId: string, number: number, userId: string) =>
  change(editor, workspaceId, number, { property: "assignee", from: null, to: userId });

describe("leaving", () => {
  it.each(["is removed", "leaves"])("clears open issues of someone who %s", async (how) => {
    const workspaceId = await team();
    const mine = { assigneeId: sam.id };
    const open = [
      await add(sam, workspaceId, mine),
      await add(ana, workspaceId, { ...mine, status: "backlog" }),
      await add(ana, workspaceId, { ...mine, status: "in_review" }),
    ].map(({ number }) => number);
    const { number: done } = await add(ana, workspaceId, { ...mine, status: "done" });
    const { number: other } = await add(ana, workspaceId, { assigneeId: ana.id });
    await trash(ana, workspaceId, open[2]!);
    await change(ana, workspaceId, open[0]!, priority("none", "high"));

    const remover = how === "leaves" ? sam : ana;
    const response = await remove(remover, workspaceId, sam);
    expect(response.status).toBe(200);
    await ana.ask(endpoints.restoreIssue, at(workspaceId, open[2]!), null);

    const left = {
      kind: "assignee_left",
      who: { userId: sam.id, name: "Sam" },
      by: remover.name,
    };
    for (const number of open) {
      const issue = await read(ana, workspaceId, number);
      expect(issue.assignee).toBeNull();
      expect(said(issue.activity).filter(({ kind }) => kind === "assignee_left")).toEqual([left]);
    }
    expect(said((await read(ana, workspaceId, open[0]!)).activity)).toEqual([
      { kind: "created", by: "Sam" },
      { kind: "priority", from: "none", to: "high", by: "Ana" },
      left,
    ]);
    await expect(read(ana, workspaceId, other)).resolves.toMatchObject({
      assignee: { userId: ana.id },
      activity: [{ kind: "created" }],
    });

    const closed = await read(ana, workspaceId, done);
    expect(closed).toMatchObject({ assignee: { userId: sam.id, name: "Sam" } });
    expect(said(closed.activity).slice(1)).toEqual([
      { kind: "assignee", from: null, to: { userId: sam.id, name: "Sam" }, by: "Ana" },
    ]);
    await change(ana, workspaceId, done, { property: "status", from: "done", to: "canceled" });
    expect((await read(ana, workspaceId, done)).assignee).not.toBeNull();
    await change(ana, workspaceId, done, { property: "status", from: "canceled", to: "todo" });
    const again = await read(ana, workspaceId, done);
    expect(again.assignee).toBeNull();
    expect(said(again.activity).slice(3)).toEqual([
      { kind: "status", from: "canceled", to: "todo", by: "Ana" },
      { ...left, by: "Ana" },
    ]);
  });

  it("keeps an assignee who is still there when a closed issue opens again", async () => {
    const workspaceId = await team();
    const { number } = await add(ana, workspaceId, { assigneeId: sam.id, status: "done" });
    await change(ana, workspaceId, number, { property: "status", from: "done", to: "todo" });
    await expect(read(ana, workspaceId, number)).resolves.toMatchObject({
      assignee: { userId: sam.id },
    });
  });

  it("never leaves someone who is gone on an issue when an assignment meets the removal", async () => {
    const endings = new Set<number>();
    for (const round of ROUNDS.slice(0, 8)) {
      const workspaceId = await team();
      const { number } = await add(ana, workspaceId);
      const requests = [
        () => assign(ana, workspaceId, number, sam.id),
        () => remove(ana, workspaceId, sam),
      ];
      const ordered = round % 2 === 0 ? requests : requests.toReversed();
      const responses = await Promise.all(ordered.map((request) => request()));
      const [assigned, removed] = round % 2 === 0 ? responses : responses.toReversed();
      expect(removed?.status).toBe(200);
      endings.add(assigned?.status ?? 0);
      const { assignee, activity } = await read(ana, workspaceId, number);
      expect(assignee).toBeNull();
      expect(said(activity).map(({ kind }) => kind)).toEqual(
        assigned?.status === 200 ? ["created", "assignee", "assignee_left"] : ["created"],
      );
    }
    expect([...endings].every((status) => [200, 400].includes(status))).toBe(true);
  });

  it.each([
    ["assignment", 200],
    ["removal", 400],
  ])("answers an assignment by who came first: the %s", async (first, status) => {
    const workspaceId = await team();
    const { number } = await add(ana, workspaceId);
    const { waiting } = await inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
      const assignment = () => assign(ana, workspaceId, number, sam.id);
      const removal = () => remove(ana, workspaceId, sam);
      const one = first === "assignment" ? assignment() : removal();
      await untilBlocked(tx, 1);
      const other = first === "assignment" ? removal() : assignment();
      await untilBlocked(tx, 2);
      return { waiting: first === "assignment" ? [one, other] : [other, one] };
    });
    const responses = await Promise.all(waiting);
    expect(responses.map((response) => response.status)).toEqual([status, 200]);
    await expect(read(ana, workspaceId, number)).resolves.toMatchObject({ assignee: null });
  });
});

const save = (writer: Person, workspaceId: string, baseRevision: number, title: string) =>
  writer.call(endpoints.saveIssueText, at(workspaceId, 1), {
    title,
    body: "Send it.",
    baseRevision,
  });

describe("title and text", () => {
  it("keeps ten minutes of one author as one version", async () => {
    const workspaceId = await team();
    await add(ana, workspaceId);
    for (const [writer, revision, title] of [
      [ana, 1, "One"],
      [ana, 2, "Two"],
      [sam, 3, "Three"],
      [sam, 4, "Four"],
    ] as const) {
      expect((await save(writer, workspaceId, revision, title)).status).toBe(200);
    }
    await later(11 * 60_000, () => save(sam, workspaceId, 5, "Five"));
    const { activity, revision, lastEdit } = await read(ana, workspaceId, 1);
    expect(said(activity)).toEqual([
      { kind: "created", by: "Ana" },
      { kind: "title", from: "Invoice", to: "Two", by: "Ana" },
      { kind: "title", from: "Two", to: "Four", by: "Sam" },
      { kind: "title", from: "Four", to: "Five", by: "Sam" },
    ]);
    expect([revision, lastEdit.by.name]).toEqual([6, "Sam"]);
  });

  it("refuses a save from an older revision, but not a repeated one", async () => {
    const workspaceId = await team();
    await add(ana, workspaceId);
    expect((await save(ana, workspaceId, 1, "Ana")).status).toBe(200);
    await expect(outcome(save(sam, workspaceId, 1, "Sam"))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    expect((await save(ana, workspaceId, 1, "Ana")).status).toBe(200);
    await expect(read(sam, workspaceId, 1)).resolves.toMatchObject({ title: "Ana", revision: 2 });
  });

  it("takes one of two saves at once, 20 times", async () => {
    const workspaceId = await team();
    await add(ana, workspaceId);
    let revision = 1;
    for (const round of ROUNDS) {
      const base = revision;
      const responses = await Promise.all([
        save(ana, workspaceId, base, `Ana ${round}`),
        save(sam, workspaceId, base, `Sam ${round}`),
      ]);
      const statuses = responses.map(({ status }) => status);
      expect(statuses.toSorted((one, other) => one - other)).toEqual([200, 409]);
      const issue = await read(ana, workspaceId, 1);
      expect(issue.title).toBe(`${statuses[0] === 200 ? "Ana" : "Sam"} ${round}`);
      ({ revision } = issue);
    }
  });

  it("stands in the activity by the clock of the database, as properties do", async () => {
    const workspaceId = await team();
    await later(60_000, () => add(ana, workspaceId));
    await later(60_000, () => save(ana, workspaceId, 1, "One"));
    await change(ana, workspaceId, 1, priority("none", "high"));
    const { activity } = await read(ana, workspaceId, 1);
    expect(said(activity).map(({ kind }) => kind)).toEqual(["created", "title", "priority"]);
  });

  it("leaves the properties alone", async () => {
    const workspaceId = await team();
    await add(ana, workspaceId);
    await Promise.all([
      save(ana, workspaceId, 1, "New"),
      change(sam, workspaceId, 1, priority("none", "high")),
    ]);
    await expect(read(ana, workspaceId, 1)).resolves.toMatchObject({
      title: "New",
      priority: "high",
    });
  });
});

describe("the list", () => {
  it("sends only what changed, and what went to Trash as gone", async () => {
    const workspaceId = await team();
    const [one, two, three] = [
      await add(ana, workspaceId),
      await add(ana, workspaceId),
      await add(ana, workspaceId),
    ];
    const first = await list(sam, workspaceId);
    expect(first).toMatchObject({ all: true, gone: [] });
    expect(first.issues.map(({ number }) => number)).toEqual([3, 2, 1]);

    await change(ana, workspaceId, 1, priority("none", "high"));
    await trash(ana, workspaceId, 2);
    await trash(ana, workspaceId, 2);
    const second = await list(sam, workspaceId, first.cursor);
    expect(second.all).toBe(false);
    expect(second.issues).toContainEqual(expect.objectContaining({ id: one.id, priority: "high" }));
    expect(second.gone).toEqual([two.id]);

    expect((await list(sam, workspaceId)).issues.map(({ id }) => id)).toEqual([three.id, one.id]);
    await expect(sam.ask(endpoints.trashedIssues, { workspaceId }, null)).resolves.toEqual([
      { id: two.id, number: 2, title: "Invoice", daysLeft: 30 },
    ]);
    await expect(outcome(sam.call(endpoints.issue, at(workspaceId, 2), null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    await expect(outcome(change(sam, workspaceId, 2, priority("none", "low")))).resolves.toEqual(
      problem(404, "not_found"),
    );

    const back = await sam.ask(endpoints.restoreIssue, at(workspaceId, 2), null);
    expect(said(back.activity)).toEqual([
      { kind: "created", by: "Ana" },
      { kind: "trashed", by: "Ana" },
      { kind: "restored", by: "Sam" },
    ]);
    const third = await list(sam, workspaceId, second.cursor);
    expect(third.issues.map(({ id }) => id)).toContain(two.id);
    expect(third.gone).toEqual([]);
  });

  it("puts an issue in Trash once when two people do it at once, 20 times", async () => {
    const workspaceId = await team();
    for (const _ of ROUNDS) {
      const { number } = await add(ana, workspaceId);
      await Promise.all([trash(ana, workspaceId, number), trash(sam, workspaceId, number)]);
      const { activity } = await ana.ask(endpoints.restoreIssue, at(workspaceId, number), null);
      expect(said(activity).map(({ kind }) => kind)).toEqual(["created", "trashed", "restored"]);
    }
  });

  it("does not miss a change that commits after a later one", async () => {
    const workspaceId = await team();
    await add(ana, workspaceId);
    await add(ana, workspaceId);
    const [release, released] = [Promise.withResolvers<null>(), Promise.withResolvers<bigint>()];
    const slow = unrestricted(async (tx) => {
      await tx.issue.updateMany({ where: { workspaceId, number: 1 }, data: { priority: "high" } });
      const [{ id }] = await tx.$queryRaw<[{ id: bigint }]>`
        SELECT pg_current_xact_id()::text::bigint AS "id"`;
      released.resolve(id);
      await release.promise;
    });
    const held = await released.promise;
    await change(ana, workspaceId, 2, priority("none", "low"));
    const during = await list(ana, workspaceId);
    expect(during.issues.map((issue) => issue.priority)).toEqual(["low", "none"]);
    expect(BigInt(during.cursor)).toBeLessThanOrEqual(held);
    release.resolve(null);
    await slow;

    for (const since of [during.cursor, String(held)]) {
      const { issues } = await list(ana, workspaceId, since);
      expect(issues).toContainEqual(expect.objectContaining({ number: 1, priority: "high" }));
    }
  });

  it("refuses a cursor that the database could not read", async () => {
    const workspaceId = await team();
    for (const since of ["-1", "1.5", "now", "9".repeat(19)]) {
      const response = await ana.call(endpoints.issues, { workspaceId }, { since });
      expect(response.status).toBe(400);
    }
  });
});

describe("a due day", () => {
  it.each(["Pacific/Kiritimati", "America/Los_Angeles"])("stays as written in %s", async (zone) => {
    const address = new URL(env.DATABASE_URL);
    address.searchParams.set("options", `-c role=company_app -c TimeZone=${zone}`);
    const kim = await person("Kim", startApp({ databaseUrl: address.href }));
    const workspaceId = await found(kim);
    await expect(add(kim, workspaceId, { dueOn: "2027-01-05" })).resolves.toMatchObject({
      dueOn: "2027-01-05",
    });
    const response = await change(kim, workspaceId, 1, {
      property: "due",
      from: "2027-01-05",
      to: "2028-02-29",
    });
    expect(response.status).toBe(200);
    const issue = await read(kim, workspaceId, 1);
    expect(issue.dueOn).toBe("2028-02-29");
    expect(said(issue.activity)).toContainEqual({
      kind: "due",
      from: "2027-01-05",
      to: "2028-02-29",
      by: "Kim",
    });
    expect((await list(kim, workspaceId)).issues[0]?.dueOn).toBe("2028-02-29");
  });

  it.each(["2027-01-05T00:00:00Z", "2027-02-30", "0000-01-01"])("is never %s", async (dueOn) => {
    const workspaceId = await found(ana);
    await expect(outcome(send(ana, workspaceId, { dueOn }))).resolves.toEqual(
      problem(400, "invalid"),
    );
  });
});

describe("the prefix", () => {
  it("comes from the name and changes without changing a number", async () => {
    const workspaceId = await team();
    const { number } = await add(ana, workspaceId);
    const about = { name: "Forma", timeZone: "UTC" };
    const { issuePrefix } = await sam.ask(endpoints.workspace, { workspaceId }, null);
    expect(issuePrefix).toBe("FOR");
    for (const refused of ["frm", "F", "1RM", "FORMAL", "F-M"]) {
      await expect(
        outcome(
          ana.call(endpoints.editWorkspace, { workspaceId }, { ...about, issuePrefix: refused }),
        ),
      ).resolves.toEqual(problem(400, "invalid"));
    }
    await ana.ask(endpoints.editWorkspace, { workspaceId }, { ...about, issuePrefix: "FRM" });
    await expect(sam.ask(endpoints.workspace, { workspaceId }, null)).resolves.toMatchObject({
      issuePrefix: "FRM",
    });
    await expect(read(sam, workspaceId, number)).resolves.toMatchObject({ number: 1 });
  });
});
