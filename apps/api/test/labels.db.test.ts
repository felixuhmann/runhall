import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import { endpoints } from "@company/shared";
import type { ChangeIssueInput, IssueActivity } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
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

const send = (author: Person, workspaceId: string, name: string, id: string = randomUUID()) =>
  author.call(endpoints.createLabel, { workspaceId }, { id, name });
const label = (workspaceId: string, name: string) =>
  ana.ask(endpoints.createLabel, { workspaceId }, { id: randomUUID(), name });
const add = (workspaceId: string, labelIds: Array<string> = []) =>
  ana.ask(
    endpoints.createIssue,
    { workspaceId },
    {
      id: randomUUID(),
      title: "Invoice",
      body: "",
      status: "todo",
      priority: "none",
      assigneeId: null,
      dueOn: null,
      parent: null,
      labelIds,
      assignment: null,
      dealId: null,
      companyId: null,
    },
  );
const at = (workspaceId: string, number: number) => ({ workspaceId, number: String(number) });
const read = (workspaceId: string, number: number) =>
  ana.ask(endpoints.issue, at(workspaceId, number), null);
const change = (editor: Person, workspaceId: string, number: number, input: ChangeIssueInput) =>
  editor.call(endpoints.changeIssue, at(workspaceId, number), input);
const swap = (from: string | null, to: string | null) => ({ property: "label", from, to }) as const;
const list = (workspaceId: string, since: string | null = null) =>
  sam.ask(endpoints.issues, { workspaceId }, { since });
const rename = (workspaceId: string, labelId: string, name: string) =>
  ana.call(endpoints.renameLabel, { workspaceId, labelId }, { name });
const remove = (workspaceId: string, labelId: string) =>
  ana.call(endpoints.deleteLabel, { workspaceId, labelId }, null);
const trash = (workspaceId: string, number: number) =>
  ana.ask(endpoints.trashIssue, at(workspaceId, number), null);

const said = (activity: Array<IssueActivity>) =>
  activity.flatMap((line) =>
    line.kind === "created"
      ? []
      : [line.kind === "label" ? `${line.added ? "+" : "-"}${line.label.name}` : line.kind],
  );
const statuses = (responses: Array<Response>) => responses.map(({ status }) => status);

/** Numbers of the issues that a list which knows everything up to now hears of after `work`. */
async function heard(workspaceId: string, work: () => Promise<Response>) {
  const marks = () =>
    unrestricted((tx) =>
      tx.issue.findMany({
        where: { workspaceId },
        select: { number: true, changedXid: true },
        orderBy: { number: "asc" },
      }),
    );
  const before = await marks();
  await work();
  const after = await marks();
  return after
    .filter(({ changedXid }, index) => changedXid !== before[index]?.changedXid)
    .map(({ number }) => number);
}

/** Lets two requests wait for the workspace, in this order. */
async function inTurn(
  workspaceId: string,
  first: () => Promise<Response>,
  second: () => Promise<Response>,
) {
  const { waiting } = await inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
    const one = first();
    await untilBlocked(tx, 1);
    const other = second();
    await untilBlocked(tx, 2);
    return { waiting: Promise.all([one, other]) };
  });
  return statuses(await waiting);
}

describe("the labels of a workspace", () => {
  it("are one when two people create the same name or repeat a request at once", async () => {
    const workspaceId = await team();
    const id = randomUUID();
    const responses = await Promise.all([
      send(ana, workspaceId, "Bug", id),
      send(ana, workspaceId, "Bug", id),
      send(sam, workspaceId, "  bug "),
    ]);
    expect(statuses(responses)).toEqual([200, 200, 200]);
    const answers = await Promise.all(responses.map((response) => response.json()));
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
    await expect(list(workspaceId)).resolves.toMatchObject({ labels: [answers[0]] });

    for (const name of [" ", "x".repeat(41)]) {
      await expect(outcome(send(ana, workspaceId, name))).resolves.toEqual(problem(400, "invalid"));
    }
  });

  it("get another name everywhere, without a change to any issue", async () => {
    const workspaceId = await team();
    const [bug, design] = [await label(workspaceId, "Bug"), await label(workspaceId, "Design")];
    const { number } = await add(workspaceId, [bug.id]);
    const { cursor } = await list(workspaceId);
    await expect(heard(workspaceId, () => rename(workspaceId, bug.id, "defect"))).resolves.toEqual(
      [],
    );
    const { labels } = await list(workspaceId, cursor);
    expect(labels).toEqual([{ id: bug.id, name: "defect" }, design]);
    await expect(read(workspaceId, number)).resolves.toMatchObject({ labels, activity: [{}] });

    await expect(outcome(rename(workspaceId, design.id, "DEFECT"))).resolves.toEqual(
      problem(409, "label_exists"),
    );
    expect((await rename(workspaceId, bug.id, "Defect")).status).toBe(200);
    await expect(outcome(rename(workspaceId, randomUUID(), "New"))).resolves.toEqual(
      problem(404, "not_found"),
    );
  });

  it("leave every issue when they are deleted, with a line outside of Trash", async () => {
    const workspaceId = await team();
    const [bug, design] = [await label(workspaceId, "Bug"), await label(workspaceId, "Design")];
    await add(workspaceId, [bug.id, design.id]);
    await add(workspaceId, [design.id]);
    await add(workspaceId, [bug.id]);
    await trash(workspaceId, 3);
    await expect(heard(workspaceId, () => remove(workspaceId, bug.id))).resolves.toEqual([1]);
    await expect(heard(workspaceId, () => remove(workspaceId, bug.id))).resolves.toEqual([]);

    const { labels, issues } = await list(workspaceId);
    expect(labels).toEqual([design]);
    expect(issues.map(({ labelIds }) => labelIds)).toEqual([[design.id], [design.id]]);
    expect(said((await read(workspaceId, 1)).activity)).toEqual(["-Bug"]);
    const back = await ana.ask(endpoints.restoreIssue, at(workspaceId, 3), null);
    expect(back.labelIds).toEqual([]);
    expect(said(back.activity)).toEqual(["trashed", "restored"]);
    // Its name is free again.
    expect((await label(workspaceId, "bug")).id).not.toBe(bug.id);
  });

  it("stay in their workspace", async () => {
    const [workspaceId, other] = [await team(), await found(ana, "Juniper")];
    const secret = await label(other, "Secret");
    const { number } = await add(workspaceId);
    await expect(outcome(rename(workspaceId, secret.id, "Taken"))).resolves.toEqual(
      problem(404, "not_found"),
    );
    expect((await remove(workspaceId, secret.id)).status).toBe(200);
    await expect(outcome(change(ana, workspaceId, number, swap(null, secret.id)))).resolves.toEqual(
      problem(400, "invalid"),
    );
    await expect(list(workspaceId)).resolves.toMatchObject({ labels: [] });
    expect((await stored(other)).labels).toMatchObject([{ id: secret.id, name: "Secret" }]);
  });
});

describe("labels on an issue", () => {
  it("both stay when two people add different ones at once, 20 times", async () => {
    const workspaceId = await team();
    const [bug, design] = [await label(workspaceId, "Bug"), await label(workspaceId, "Design")];
    for (const _ of ROUNDS) {
      const { number } = await add(workspaceId);
      const responses = await Promise.all([
        change(ana, workspaceId, number, swap(null, bug.id)),
        change(sam, workspaceId, number, swap(null, design.id)),
      ]);
      expect(statuses(responses)).toEqual([200, 200]);
      const { labelIds, activity } = await read(workspaceId, number);
      expect(new Set(labelIds)).toEqual(new Set([bug.id, design.id]));
      expect(new Set(said(activity))).toEqual(new Set(["+Bug", "+Design"]));
    }
  });

  it("change once when two people do the same at once, 20 times", async () => {
    const workspaceId = await team();
    const bug = await label(workspaceId, "Bug");
    for (const _ of ROUNDS) {
      const { number } = await add(workspaceId);
      for (const input of [swap(null, bug.id), swap(bug.id, null)]) {
        const responses = await Promise.all([
          change(ana, workspaceId, number, input),
          change(sam, workspaceId, number, input),
        ]);
        expect(statuses(responses)).toEqual([200, 200]);
      }
      const { labelIds, activity } = await read(workspaceId, number);
      expect(labelIds).toEqual([]);
      expect(said(activity)).toEqual(["+Bug", "-Bug"]);
    }
  });

  it("reach a list that asks what changed, and only when they changed", async () => {
    const workspaceId = await team();
    const bug = await label(workspaceId, "Bug");
    const { id, number } = await add(workspaceId);
    await add(workspaceId);
    const { cursor } = await list(workspaceId);
    const put = () => change(ana, workspaceId, number, swap(null, bug.id));
    await expect(heard(workspaceId, put)).resolves.toEqual([number]);
    await expect(heard(workspaceId, put)).resolves.toEqual([]);
    const { issues, labels } = await list(workspaceId, cursor);
    expect(labels).toEqual([bug]);
    expect(issues).toContainEqual(expect.objectContaining({ id, labelIds: [bug.id] }));
  });

  it("are replaced one by one, or not at all", async () => {
    const workspaceId = await team();
    const [bug, design, legal] = [
      await label(workspaceId, "Bug"),
      await label(workspaceId, "Design"),
      await label(workspaceId, "Legal"),
    ];
    const { number } = await add(workspaceId, [bug.id, legal.id, legal.id]);
    const move = change.bind(null, ana, workspaceId, number);
    const labelIds = async () => new Set((await read(workspaceId, number)).labelIds);

    expect((await move(swap(bug.id, design.id))).status).toBe(200);
    await expect(labelIds()).resolves.toEqual(new Set([design.id, legal.id]));
    // The same again, and one that is there already.
    expect((await move(swap(bug.id, design.id))).status).toBe(200);
    expect((await move(swap(legal.id, design.id))).status).toBe(200);
    expect((await move(swap(design.id, design.id))).status).toBe(200);
    await expect(labelIds()).resolves.toEqual(new Set([design.id]));
    await expect(outcome(move(swap(bug.id, legal.id)))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    await remove(workspaceId, legal.id);
    await expect(outcome(move(swap(design.id, legal.id)))).resolves.toEqual(
      problem(400, "invalid"),
    );
    const issue = await read(workspaceId, number);
    expect(issue.labelIds).toEqual([design.id]);
    expect(said(issue.activity)).toEqual(["-Bug", "+Design", "-Legal"]);
  });

  it("start with the issue, or the issue does not start", async () => {
    const workspaceId = await team();
    const bug = await label(workspaceId, "Bug");
    const issue = await add(workspaceId, [bug.id]);
    expect(issue).toMatchObject({ labelIds: [bug.id], labels: [bug], activity: [{}] });
    const gone = { ...issue, id: randomUUID(), assigneeId: null, labelIds: [randomUUID()] };
    await expect(outcome(ana.call(endpoints.createIssue, { workspaceId }, gone))).resolves.toEqual(
      problem(400, "invalid"),
    );
    await expect(add(workspaceId)).resolves.toMatchObject({ number: issue.number + 1 });

    await trash(workspaceId, issue.number);
    await expect(
      outcome(change(ana, workspaceId, issue.number, swap(bug.id, null))),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("do not outlive a label that is deleted at the same time", async () => {
    const workspaceId = await team();
    const [bug, design] = [await label(workspaceId, "Bug"), await label(workspaceId, "Design")];
    const { number } = await add(workspaceId);
    const put = (labelId: string) => () => change(sam, workspaceId, number, swap(null, labelId));
    await expect(
      inTurn(workspaceId, put(bug.id), () => remove(workspaceId, bug.id)),
    ).resolves.toEqual([200, 200]);
    await expect(
      inTurn(workspaceId, () => remove(workspaceId, design.id), put(design.id)),
    ).resolves.toEqual([200, 400]);
    const { labelIds, activity } = await read(workspaceId, number);
    expect(labelIds).toEqual([]);
    expect(said(activity)).toEqual(["+Bug", "-Bug"]);
  });
});

const priority = (from: "none" | "low", to: "high") =>
  ({ property: "priority", from, to }) as const;
const place = (to: string, nested: ReturnType<typeof priority> | null = null) =>
  ({ property: "position", to, change: nested }) as const;

describe("the place by hand", () => {
  it("reaches a list and leaves no line", async () => {
    const workspaceId = await team();
    const { number, position } = await add(workspaceId);
    expect(position).toBeNull();
    const move = () => change(ana, workspaceId, number, place("0590"));
    await expect(heard(workspaceId, move)).resolves.toEqual([number]);
    await expect(heard(workspaceId, move)).resolves.toEqual([]);
    const issue = await read(workspaceId, number);
    expect(issue).toMatchObject({ position: "0590", activity: [{ kind: "created" }] });
    for (const to of ["", "-1", "1.5", "a"]) {
      expect((await change(ana, workspaceId, number, place(to))).status).toBe(400);
    }
  });

  it("is saved together with the change of a drop, or not at all", async () => {
    const workspaceId = await team();
    const { number } = await add(workspaceId);
    await expect(
      outcome(change(ana, workspaceId, number, place("4", priority("low", "high")))),
    ).resolves.toEqual(problem(409, "changed_elsewhere"));
    await expect(read(workspaceId, number)).resolves.toMatchObject({
      position: null,
      priority: "none",
    });
    const both = place("4", priority("none", "high"));
    expect((await change(ana, workspaceId, number, both)).status).toBe(200);
    const issue = await read(workspaceId, number);
    expect(issue).toMatchObject({ position: "4", priority: "high" });
    expect(issue.activity).toHaveLength(2);
  });

  it("is the last one that somebody chose", async () => {
    const workspaceId = await team();
    const { number } = await add(workspaceId);
    const responses = await Promise.all([
      change(ana, workspaceId, number, place("4")),
      change(sam, workspaceId, number, place("6")),
    ]);
    expect(statuses(responses)).toEqual([200, 200]);
    expect(["4", "6"]).toContain((await read(workspaceId, number)).position);
  });
});
