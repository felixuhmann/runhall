import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import { endpoints, noDealFilter } from "@company/shared";
import type { DealViewSettings, IssueViewSettings, SavedView } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  db,
  found,
  join,
  newView,
  outcome,
  person,
  problem,
  stored,
  untilBlocked,
  viewOf,
} from "./harness.ts";
import type { Person } from "./harness.ts";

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

const high = viewOf({ priority: ["high"], layout: "board" });
const low = viewOf({ priority: ["low"] });

const create = (
  author: Person,
  workspaceId: string,
  input: { id?: string; name?: string; settings?: IssueViewSettings } = {},
) =>
  author.call(
    endpoints.createView,
    { workspaceId },
    { id: randomUUID(), kind: "issue", name: "Urgent work", settings: high, ...input },
  );
const add = async (workspaceId: string, name?: string): Promise<SavedView> =>
  endpoints.createView.output.parse(
    await (await create(ana, workspaceId, name === undefined ? {} : { name })).json(),
  );
const rename = (author: Person, workspaceId: string, viewId: string, name: string) =>
  author.call(endpoints.renameView, { workspaceId, viewId }, { name });
const update = (
  author: Person,
  workspaceId: string,
  viewId: string,
  revision: number,
  next: IssueViewSettings,
) =>
  author.call(
    endpoints.updateView,
    { workspaceId, viewId },
    { kind: "issue", revision, settings: next },
  );
const remove = (author: Person, workspaceId: string, viewId: string) =>
  author.call(endpoints.deleteView, { workspaceId, viewId }, null);
const list = (workspaceId: string, since: string | null = null) =>
  sam.ask(endpoints.issues, { workspaceId }, { since });
const views = async (workspaceId: string) => (await list(workspaceId)).views;

const statuses = (responses: Array<Response>) => responses.map(({ status }) => status);

/** Lets two requests wait for the same view, in this order. */
async function inTurn(
  workspaceId: string,
  viewId: string,
  first: () => Promise<Response>,
  second: () => Promise<Response>,
) {
  const { waiting } = await inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
    await tx.$queryRaw`
      SELECT 1 FROM "saved_view"
      WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${viewId}::uuid FOR UPDATE`;
    const one = first();
    await untilBlocked(tx, 1);
    const other = second();
    await untilBlocked(tx, 2);
    return { waiting: Promise.all([one, other]) };
  });
  return statuses(await waiting);
}

describe("the saved views of a workspace", () => {
  it("reach everyone with every answer of the list, by name, also when none is left", async () => {
    const workspaceId = await team();
    const { cursor } = await list(workspaceId);
    const [second, first] = [await add(workspaceId, "Zebra"), await add(workspaceId, " apple ")];
    expect(first).toEqual({
      id: first.id,
      kind: "issue",
      name: "apple",
      settings: high,
      revision: 1,
    });
    await expect(list(workspaceId, cursor)).resolves.toMatchObject({
      all: false,
      issues: [],
      views: [first, second],
    });
    await Promise.all([first, second].map(({ id }) => remove(sam, workspaceId, id)));
    await expect(list(workspaceId, cursor)).resolves.toMatchObject({ all: false, views: [] });
  });

  it("are one when a request repeats, and it stays as it became since", async () => {
    const workspaceId = await team();
    const id = randomUUID();
    const responses = await Promise.all([
      create(ana, workspaceId, { id }),
      create(ana, workspaceId, { id }),
    ]);
    expect(statuses(responses)).toEqual([200, 200]);
    await rename(sam, workspaceId, id, "Fires");
    await update(sam, workspaceId, id, 1, low);
    const now = { id, kind: "issue", name: "Fires", settings: low, revision: 2 };
    await expect((await create(ana, workspaceId, { id })).json()).resolves.toEqual(now);
    await expect(views(workspaceId)).resolves.toEqual([now]);
    // Two views can have one name.
    await add(workspaceId, "Fires");
    await expect(views(workspaceId)).resolves.toHaveLength(2);
  });

  it("stand in an order that capitals do not change", async () => {
    const workspaceId = await team();
    const [first = "", second = ""] = [randomUUID(), randomUUID()].toSorted();
    await create(ana, workspaceId, { id: second, name: "fires" });
    await create(ana, workspaceId, { id: first, name: "Fires" });
    const inOrder = (await views(workspaceId)).map(({ id }) => id);
    expect(inOrder).toEqual([first, second]);
  });

  it("refuse what is no view", async () => {
    const workspaceId = await team();
    for (const name of [" ", "x".repeat(81)]) {
      await expect(outcome(create(ana, workspaceId, { name }))).resolves.toEqual(
        problem(400, "invalid"),
      );
    }
    const { method } = endpoints.createView;
    const trash = { ...newView(), settings: { ...high, view: "trash" } };
    await expect(
      outcome(ana.send(method, `/api/workspaces/${workspaceId}/views`, trash)),
    ).resolves.toEqual(problem(400, "invalid"));
    await expect(views(workspaceId)).resolves.toEqual([]);
  });

  it("stay in their workspace", async () => {
    const [workspaceId, other] = [await team(), await found(ana, "Juniper")];
    const secret = await add(other, "Secret");
    for (const request of [
      rename(ana, workspaceId, secret.id, "Taken"),
      update(ana, workspaceId, secret.id, 1, low),
      rename(sam, other, secret.id, "Taken"),
      remove(sam, other, secret.id),
      create(sam, other),
    ]) {
      await expect(outcome(request)).resolves.toEqual(problem(404, "not_found"));
    }
    expect((await remove(ana, workspaceId, secret.id)).status).toBe(200);
    await expect(views(workspaceId)).resolves.toEqual([]);
    expect((await stored(other)).views).toMatchObject([{ id: secret.id, name: "Secret" }]);
  });
});

const dealViews = async (workspaceId: string) =>
  (await sam.ask(endpoints.deals, { workspaceId }, null)).views;

describe("saved views of deals", () => {
  const ours: DealViewSettings = {
    ...noDealFilter,
    view: "all",
    state: ["won"],
    closed: ["quarter", "2026-01-01..2026-03-31"],
    order: "value",
    layout: "table",
  };

  it("reach everyone with the deals, and those of issues with the issues", async () => {
    const workspaceId = await team();
    const issues = await add(workspaceId);
    const input = { id: randomUUID(), kind: "deal" as const, name: "Our quarter", settings: ours };
    const view = await ana.ask(endpoints.createView, { workspaceId }, input);
    expect(view).toEqual({ ...input, revision: 1 });
    await expect(dealViews(workspaceId)).resolves.toEqual([view]);
    await expect(views(workspaceId)).resolves.toEqual([issues]);

    const settings = { ...ours, lostReason: ["price" as const] };
    await sam.ask(
      endpoints.updateView,
      { workspaceId, viewId: view.id },
      { kind: "deal", revision: 1, settings },
    );
    await rename(sam, workspaceId, view.id, "Won");
    await expect(dealViews(workspaceId)).resolves.toEqual([
      { ...view, name: "Won", settings, revision: 2 },
    ]);
    await remove(ana, workspaceId, view.id);
    await expect(dealViews(workspaceId)).resolves.toEqual([]);
  });

  it("keep only settings of their kind", async () => {
    const workspaceId = await team();
    const id = randomUUID();
    await ana.ask(
      endpoints.createView,
      { workspaceId },
      { id, kind: "deal", name: "Won", settings: ours },
    );
    await expect(outcome(update(ana, workspaceId, id, 1, low))).resolves.toEqual(
      problem(404, "not_found"),
    );
    const mixed = { ...newView(), kind: "deal" };
    await expect(
      outcome(ana.send(endpoints.createView.method, `/api/workspaces/${workspaceId}/views`, mixed)),
    ).resolves.toEqual(problem(400, "invalid"));
    await expect(dealViews(workspaceId)).resolves.toMatchObject([
      { id, settings: ours, revision: 1 },
    ]);
  });
});

/** A field of deals with two choices. */
async function withField(workspaceId: string) {
  const [first, second] = [
    { id: randomUUID(), name: "Website" },
    { id: randomUUID(), name: "App" },
  ];
  const id = randomUUID();
  await ana.ask(
    endpoints.changeSalesSettings,
    { workspaceId },
    {
      change: "addField",
      id,
      kind: "deal",
      name: "Work",
      type: "choice",
      choices: [first, second],
    },
  );
  return { fieldId: id, first: first.id, second: second.id };
}
const addOfDeals = (workspaceId: string, settings: Partial<DealViewSettings>) =>
  ana.ask(
    endpoints.createView,
    { workspaceId },
    {
      id: randomUUID(),
      kind: "deal",
      name: "Ours",
      settings: { ...noDealFilter, view: "all", order: "value", layout: "table", ...settings },
    },
  );

describe("a view with something that somebody deletes", () => {
  const keptId = randomUUID();

  it("loses a label, for issues and for deals", async () => {
    const workspaceId = await team();
    const [gone, kept] = [randomUUID(), randomUUID()];
    for (const [id, name] of [
      [gone, "bug"],
      [kept, "later"],
    ] as const) {
      await ana.ask(endpoints.createLabel, { workspaceId }, { id, name });
    }
    const label = [gone, "none" as const, kept];
    await create(ana, workspaceId, { settings: viewOf({ label, priority: ["high"] }) });
    const other = await addOfDeals(workspaceId, { label: [gone], state: ["won"] });
    const untouched = await addOfDeals(workspaceId, { label: [kept] });
    await ana.ask(endpoints.deleteLabel, { workspaceId, labelId: gone }, null);
    await expect(views(workspaceId)).resolves.toMatchObject([
      { settings: viewOf({ label: ["none", kept], priority: ["high"] }), revision: 2 },
    ]);
    const now = await dealViews(workspaceId);
    expect(now.find(({ id }) => id === other.id)).toMatchObject({
      settings: { ...other.settings, label: [] },
      revision: 2,
    });
    expect(now.find(({ id }) => id === untouched.id)).toEqual(untouched);
  });

  it("loses a stage", async () => {
    const workspaceId = await team();
    const { stages } = await ana.ask(endpoints.deals, { workspaceId }, null);
    const [first, second] = stages.map(({ id }) => id);
    const view = await addOfDeals(workspaceId, { stage: [first!], company: [keptId] });
    await ana.ask(
      endpoints.changeSalesSettings,
      { workspaceId },
      { change: "deleteStage", id: first!, to: second! },
    );
    await expect(dealViews(workspaceId)).resolves.toEqual([
      { ...view, settings: { ...view.settings, stage: [] }, revision: 2 },
    ]);
  });

  it("loses a field in its filter and in its order, and a choice", async () => {
    const workspaceId = await team();
    const { fieldId, first, second } = await withField(workspaceId);
    const words = { by: "words", fieldId: keptId, words: "yes" } as const;
    const both = { by: "choice", fieldId, choices: [first, second] } as const;
    const one = { by: "choice", fieldId, choices: [first] } as const;
    const settingsOf = async () => {
      const now = await dealViews(workspaceId);
      return [wide, narrow].map(({ id }) => {
        const { settings, revision } = now.find((it) => it.id === id)!;
        const { fields, order } = settings;
        return { fields, order, revision };
      });
    };
    const wide = await addOfDeals(workspaceId, {
      fields: [words, { ...both, choices: [first, second] }],
      order: fieldId,
    });
    const narrow = await addOfDeals(workspaceId, { fields: [{ ...one, choices: [first] }, words] });
    await ana.ask(
      endpoints.changeSalesSettings,
      { workspaceId },
      { change: "deleteChoice", fieldId, id: first },
    );
    await expect(settingsOf()).resolves.toEqual([
      { fields: [words, { ...both, choices: [second] }], order: fieldId, revision: 2 },
      { fields: [words], order: "value", revision: 2 },
    ]);
    await ana.ask(
      endpoints.changeSalesSettings,
      { workspaceId },
      { change: "deleteField", id: fieldId },
    );
    await expect(settingsOf()).resolves.toMatchObject([
      { fields: [words], order: "closes" },
      { fields: [words], order: "value", revision: 2 },
    ]);
    expect((await settingsOf())[0]!.revision).toBeGreaterThan(2);
  });
});

describe("two people who change a view", () => {
  it("save one of two settings that began from the same", async () => {
    const workspaceId = await team();
    const { id } = await add(workspaceId);
    const mine = () => update(ana, workspaceId, id, 1, viewOf());
    await expect(
      inTurn(workspaceId, id, mine, () => update(sam, workspaceId, id, 1, low)),
    ).resolves.toEqual([200, 409]);
    await expect(outcome(update(sam, workspaceId, id, 1, low))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    const now = { id, kind: "issue", name: "Urgent work", settings: viewOf(), revision: 2 };
    await expect(views(workspaceId)).resolves.toEqual([now]);
    // A request whose answer got lost finds what it saved.
    await expect((await mine()).json()).resolves.toEqual(now);
    await expect(views(workspaceId)).resolves.toEqual([now]);
  });

  it("both save when one gives a name, and the last name wins", async () => {
    const workspaceId = await team();
    const { id } = await add(workspaceId);
    await expect(
      inTurn(
        workspaceId,
        id,
        () => rename(ana, workspaceId, id, "Fires"),
        () => update(sam, workspaceId, id, 1, low),
      ),
    ).resolves.toEqual([200, 200]);
    await expect(
      inTurn(
        workspaceId,
        id,
        () => rename(ana, workspaceId, id, "First"),
        () => rename(sam, workspaceId, id, "Last"),
      ),
    ).resolves.toEqual([200, 200]);
    await expect(views(workspaceId)).resolves.toEqual([
      { id, kind: "issue", name: "Last", settings: low, revision: 2 },
    ]);
  });

  it("change nothing that is deleted, and can delete it twice", async () => {
    const workspaceId = await team();
    const { id } = await add(workspaceId);
    await expect(
      inTurn(
        workspaceId,
        id,
        () => remove(ana, workspaceId, id),
        () => update(sam, workspaceId, id, 1, low),
      ),
    ).resolves.toEqual([200, 404]);
    expect((await remove(sam, workspaceId, id)).status).toBe(200);
    await expect(outcome(rename(sam, workspaceId, id, "Back"))).resolves.toEqual(
      problem(404, "not_found"),
    );
    await expect(views(workspaceId)).resolves.toEqual([]);
  });
});
