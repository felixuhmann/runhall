import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { inScope } from "@company/db";
import { endpoints } from "@company/shared";
import type { ChangeIssueInput, CreateIssueInput, Issue } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  browser,
  db,
  found,
  join,
  outcome,
  PASSWORD,
  person,
  problem,
  unrestricted,
  untilBlocked,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;
let jay: Person;

beforeAll(async () => {
  [ana, sam, jay] = await Promise.all([person("Ana"), person("Sam"), person("Jay")]);
});

type Place = Record<"workspaceId" | "number", string>;

async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  await join(ana, workspaceId, jay);
  return workspaceId;
}

/** Of the person who asks, so it is news for nobody unless it names an assignee. */
async function add(
  author: Person,
  workspaceId: string,
  input: Partial<CreateIssueInput> = {},
): Promise<Place> {
  const { number } = await author.ask(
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
      labelIds: [],
      ...input,
    },
  );
  return { workspaceId, number: String(number) };
}
/** An issue that Jay created and nobody else has to do with. */
const start = async () => add(jay, await team());

const read = (reader: Person, at: Place) => reader.ask(endpoints.issue, at, null);
const send = (
  author: Person,
  at: Place,
  body: string,
  { id = randomUUID(), parentId = null }: { id?: string; parentId?: string | null } = {},
) => author.call(endpoints.createComment, at, { id, parentId, body });
async function write(author: Person, at: Place, body: string, parentId: string | null = null) {
  const id = randomUUID();
  await author.ask(endpoints.createComment, at, { id, parentId, body });
  return id;
}
const edit = (author: Person, at: Place, commentId: string, body: string) =>
  author.call(endpoints.editComment, { ...at, commentId }, { body });
const erase = (author: Person, at: Place, commentId: string) =>
  author.call(endpoints.deleteComment, { ...at, commentId }, null);
const follow = (who: Person, at: Place, following: boolean) =>
  who.ask(endpoints.followIssue, at, { following });
const see = (who: Person, at: Place, through: number) =>
  who.ask(endpoints.readIssueNews, at, { through });
const change = (editor: Person, at: Place, input: ChangeIssueInput) =>
  editor.ask(endpoints.changeIssue, at, input);
const assign = (editor: Person, at: Place, from: string | null, to: string | null) =>
  change(editor, at, { property: "assignee", from, to });
const move = (editor: Person, at: Place, from: Issue["status"], to: Issue["status"]) =>
  change(editor, at, { property: "status", from, to });
const named = ({ id }: Person) => `<person:${id}>`;

const inboxOf = (who: Person, { workspaceId }: Pick<Place, "workspaceId">) =>
  who.ask(endpoints.inbox, { workspaceId }, null);
/** What is new for someone, the oldest first, in few words. */
const newsFor = async (who: Person, at: Pick<Place, "workspaceId">) =>
  (await inboxOf(who, at)).issues.flatMap(({ items }) =>
    items.toReversed().map((item) => {
      const by = item.by.name;
      return item.kind === "comment"
        ? `${by} ${item.isMention ? "mentioned" : "commented"}: ${item.text}`
        : item.kind === "closed"
          ? `${by} closed: ${item.to}`
          : `${by} assigned`;
    }),
  );
const commentsOf = ({ activity }: Issue) => activity.filter((line) => line.kind === "comment");

const holdIssue = <T>({ workspaceId, number }: Place, during: () => Promise<T>, requests = 2) =>
  inScope(db, { userId: ana.id, workspaceId }, async (tx) => {
    await tx.$queryRaw`
      SELECT 1 FROM "issue"
      WHERE "workspace_id" = ${workspaceId}::uuid AND "number" = ${Number(number)} FOR UPDATE`;
    const waiting = during();
    await untilBlocked(tx, requests);
    return { waiting };
  });

const missing = problem(404, "not_found");
const invalid = problem(400, "invalid");
const forbidden = problem(403, "forbidden");

describe("a comment", () => {
  it("stands in the activity with its replies, by the names people have now", async () => {
    const at = await start();
    const question = await write(ana, at, `Is it paid, ${named(sam)}?`);
    await move(jay, at, "todo", "in_review");
    await write(sam, at, "Not yet.", question);
    const { activity } = await read(jay, at);
    expect(activity.map(({ kind }) => kind)).toEqual(["created", "comment", "status"]);
    const [comment] = commentsOf(await read(jay, at));
    expect(comment).toMatchObject({
      id: question,
      authorId: ana.id,
      by: { name: "Ana", face: null },
      body: `Is it paid, ${named(sam)}?`,
      mentions: [{ userId: sam.id, name: "Sam" }],
      editedAt: null,
      replies: [{ by: { name: "Sam" }, body: "Not yet.", mentions: [] }],
    });
    const rename = (name: string) =>
      unrestricted((tx) => tx.user.update({ where: { id: sam.id }, data: { name } }));
    await rename("Samira");
    const [renamed] = commentsOf(await read(jay, at));
    await rename("Sam");
    expect(renamed).toMatchObject({
      mentions: [{ name: "Samira" }],
      replies: [{ by: { name: "Samira" } }],
    });
  });

  it("is saved once when its request repeats, also after it changed", async () => {
    const at = await start();
    const { waiting } = await holdIssue(at, () => {
      const id = randomUUID();
      return Promise.all([send(ana, at, "Paid.", { id }), send(ana, at, "Paid.", { id })]);
    });
    expect((await waiting).map(({ status }) => status)).toEqual([200, 200]);
    const [first, ...others] = commentsOf(await read(ana, at));
    expect(others).toEqual([]);
    const id = first?.id ?? "";
    await expect(outcome(send(sam, at, "Paid.", { id }))).resolves.toEqual(
      problem(409, "already_created"),
    );

    const answer = randomUUID();
    await send(sam, at, "Thanks.", { id: answer, parentId: id });
    await erase(ana, at, id);
    expect((await send(sam, at, "Thanks.", { id: answer, parentId: id })).status).toBe(200);
    await erase(sam, at, answer);
    expect((await send(sam, at, "Thanks.", { id: answer, parentId: id })).status).toBe(200);
    expect((await send(ana, at, "Paid.", { id })).status).toBe(200);
    expect(commentsOf(await read(ana, at))).toEqual([]);
  });

  it("has one level of replies, on its own issue", async () => {
    const at = await start();
    const elsewhere = await add(jay, at.workspaceId);
    const top = await write(ana, at, "Paid?");
    const reply = await write(sam, at, "No.", top);
    await expect(outcome(send(ana, at, "When?", { parentId: reply }))).resolves.toEqual(invalid);
    await expect(outcome(send(ana, elsewhere, "Yes", { parentId: top }))).resolves.toEqual(missing);
    await expect(outcome(send(ana, at, " \n"))).resolves.toEqual(invalid);
  });

  it("is only changed by its author", async () => {
    const at = await start();
    const id = await write(ana, at, "Paid.");
    await expect(outcome(edit(sam, at, id, "Not paid."))).resolves.toEqual(forbidden);
    await expect(outcome(erase(sam, at, id))).resolves.toEqual(forbidden);
    expect((await edit(ana, at, id, "Paid.")).status).toBe(200);
    expect(commentsOf(await read(sam, at))).toMatchObject([{ body: "Paid.", editedAt: null }]);
    expect((await edit(ana, at, id, "Paid today.")).status).toBe(200);
    expect(commentsOf(await read(sam, at))).toMatchObject([
      { body: "Paid today.", editedAt: expect.any(String) },
    ]);
  });

  it("stays without its words while it has replies", async () => {
    const at = await start();
    const top = await write(ana, at, `Paid, ${named(sam)}?`);
    const reply = await write(sam, at, "No.", top);
    const other = await write(ana, at, "Wrong issue.");
    expect((await erase(ana, at, other)).status).toBe(200);
    expect((await erase(ana, at, top)).status).toBe(200);
    expect((await erase(ana, at, top)).status).toBe(200);
    expect(commentsOf(await read(jay, at))).toMatchObject([
      { id: top, body: null, mentions: [], replies: [{ id: reply, body: "No." }] },
    ]);
    await expect(outcome(edit(ana, at, top, "Back"))).resolves.toEqual(missing);
    await expect(outcome(send(jay, at, "Why?", { parentId: top }))).resolves.toEqual(missing);
    await expect(newsFor(jay, at)).resolves.toEqual(["Sam commented: No."]);
    await erase(sam, at, reply);
    expect(commentsOf(await read(jay, at))).toEqual([]);
  });

  it("never lands on an issue that went to Trash before it", async () => {
    const at = await start();
    const { waiting } = await holdIssue(at, async () => {
      const trashed = ana.call(endpoints.trashIssue, at, null);
      await sleep(200);
      return { trashed, sent: outcome(send(sam, at, "Too late.")) };
    });
    const { trashed, sent } = await waiting;
    expect((await trashed).status).toBe(200);
    await expect(sent).resolves.toEqual(missing);
  });
});

describe("news", () => {
  it("is a mention for someone who does not follow, until they saw it on any device", async () => {
    const at = await start();
    await write(ana, at, "Nobody has to know this.");
    const before = await inboxOf(sam, at);
    expect(before.issues).toEqual([]);
    await write(ana, at, `Can you look, <person:${sam.id.toUpperCase()}>?`);

    const { issues, waiting, news } = await inboxOf(sam, at);
    expect({ waiting, news }).toEqual({ waiting: before.waiting, news: before.news });
    expect(issues).toEqual([
      {
        issue: { id: (await read(sam, at)).id, number: Number(at.number), title: "Invoice" },
        items: [
          {
            kind: "comment",
            position: 2,
            by: { name: "Ana", face: null },
            at: expect.any(String),
            text: "Can you look, @Sam?",
            isMention: true,
          },
        ],
      },
    ]);
    await expect(newsFor(ana, at)).resolves.toEqual([]);
    await expect(newsFor(jay, at)).resolves.toHaveLength(2);

    const phone = { ...sam, ...browser() };
    await phone.send("POST", "/api/auth/sign-in/email", { email: sam.email, password: PASSWORD });
    await expect(newsFor(phone, at)).resolves.toHaveLength(1);
    await see(sam, at, 2);
    await expect(newsFor(sam, at)).resolves.toEqual([]);
    await expect(newsFor(phone, at)).resolves.toEqual([]);
  });

  it("shows how a long comment begins, without half a link", async () => {
    const at = await start();
    await write(
      ana,
      at,
      `<person:${sam.id}> ${"word ".repeat(52)}<issue:1> <page:${at.workspaceId}>`,
    );
    expect((await inboxOf(sam, at)).issues).toMatchObject([
      { items: [{ text: `@Sam ${"word ".repeat(52)}<issue:1>…` }] },
    ]);
    await write(ana, at, `**${"word ".repeat(60)}end**`);
    expect((await newsFor(sam, at)).at(-1)).toBe(`Ana commented: **${"word ".repeat(55)}wor…**`);
  });

  it("is an assignment for whoever got it, also in a new issue, and closing for whoever follows", async () => {
    const workspaceId = await team();
    const at = await add(ana, workspaceId, { assigneeId: sam.id });
    await expect(newsFor(sam, at)).resolves.toEqual(["Ana assigned"]);
    expect((await read(sam, at)).activity).toMatchObject([
      { kind: "created" },
      { kind: "assignee", from: null, to: { userId: sam.id }, by: { name: "Ana" } },
    ]);
    await assign(ana, at, sam.id, jay.id);
    await expect(newsFor(sam, at)).resolves.toEqual(["Ana assigned"]);
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana assigned"]);
    await move(jay, at, "todo", "in_review");
    await move(jay, at, "in_review", "done");
    await move(jay, at, "done", "canceled");
    await move(jay, at, "canceled", "todo");
    await expect(newsFor(sam, at)).resolves.toEqual(["Ana assigned", "Jay closed: done"]);
    await expect(newsFor(ana, at)).resolves.toEqual(["Jay closed: done"]);
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana assigned"]);

    const own = await add(sam, workspaceId, { assigneeId: sam.id });
    expect((await read(sam, own)).activity).toHaveLength(1);
    await expect(newsFor(sam, own)).resolves.toHaveLength(2);
  });

  it("is the same when a card is moved to someone, and a place alone is none", async () => {
    const workspaceId = await team();
    const at = await add(ana, workspaceId);
    const place = { property: "position", to: "5" } as const;
    await change(ana, at, {
      ...place,
      change: { property: "assignee", from: null, to: sam.id },
    });
    await expect(newsFor(sam, at)).resolves.toEqual(["Ana assigned"]);
    await change(jay, at, { ...place, to: "6", change: null });
    await expect(newsFor(sam, at)).resolves.toEqual(["Ana assigned"]);
    await expect(newsFor(ana, at)).resolves.toEqual([]);
    const { following, news } = await read(sam, at);
    expect({ following, news }).toEqual({ following: true, news: 1 });
  });

  it("goes on after what was seen, and an old window never brings it back", async () => {
    const at = await start();
    await write(ana, at, "One");
    await write(jay, at, "Mine");
    await write(sam, at, "Two");
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana commented: One", "Sam commented: Two"]);
    const { news, seen } = await read(jay, at);
    expect({ news, seen }).toEqual({ news: 3, seen: 0 });
    await write(ana, at, "Three");
    await see(jay, at, news);
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana commented: Three"]);
    await see(jay, at, 1);
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana commented: Three"]);
    await see(jay, at, 1000);
    await write(ana, at, "Four");
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana commented: Four"]);
  });

  it("misses no comment that waited for another one", async () => {
    const at = await start();
    const { waiting } = await holdIssue(at, () =>
      Promise.all([send(ana, at, "One"), send(sam, at, "Two")]),
    );
    await waiting;
    const first = (await inboxOf(jay, at)).issues[0]?.items.at(-1);
    await see(jay, at, first?.position ?? 0);
    await expect(newsFor(jay, at)).resolves.toHaveLength(1);
    expect(first?.position).toBe(1);
    await see(jay, at, 2);
    await expect(newsFor(jay, at)).resolves.toEqual([]);
  });

  it("counts exactly what is on the screen, also when a comment comes in while it loads", async () => {
    const at = await start();
    await write(ana, at, "One");
    const mark = { workspaceId: at.workspaceId, number: Number(at.number) };
    const loading = await unrestricted(async (tx) => {
      await tx.$executeRaw`LOCK TABLE issue_comment IN ACCESS EXCLUSIVE MODE`;
      const reading = read(jay, at);
      await untilBlocked(tx);
      const [issue] = await tx.issue.updateManyAndReturn({ where: mark, data: { news: 2 } });
      await tx.issueComment.create({
        data: {
          workspaceId: at.workspaceId,
          issueId: issue?.id ?? "",
          id: randomUUID(),
          authorId: ana.id,
          body: "Two",
          named: [],
          position: 2,
        },
      });
      return { reading };
    });
    const issue = await loading.reading;
    expect(issue.news).toBe(1);
    expect(commentsOf(issue)).toHaveLength(1);
    await see(jay, at, issue.news);
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana commented: Two"]);
  });

  it("is quiet when words change, and goes with them", async () => {
    const at = await start();
    const id = await write(ana, at, "Payd.");
    await see(jay, at, 1);
    await edit(ana, at, id, `Paid, ${named(sam)} and ${named(jay)}.`);
    await expect(newsFor(jay, at)).resolves.toEqual([]);
    await expect(newsFor(sam, at)).resolves.toEqual([]);
    await expect(read(sam, at)).resolves.toMatchObject({ following: false, seen: null });
    const other = await write(ana, at, "Wrong issue.");
    await expect(newsFor(jay, at)).resolves.toHaveLength(1);
    await erase(ana, at, other);
    await expect(newsFor(jay, at)).resolves.toEqual([]);
  });

  it("reaches whom a comment named when it was written, whatever its author changes", async () => {
    const at = await start();
    await follow(sam, at, false);
    const id = await write(ana, at, `Paid, ${named(sam)}?`);
    await edit(ana, at, id, `Paid today, ${named(jay)}?`);
    await expect(newsFor(sam, at)).resolves.toEqual(["Ana mentioned: Paid today, @Jay?"]);
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana commented: Paid today, @Jay?"]);
    await erase(ana, at, id);
    await expect(newsFor(sam, at)).resolves.toEqual([]);
    const plain = await write(ana, at, "Anyone?");
    await edit(ana, at, plain, `Anyone, ${named(sam)}?`);
    await expect(newsFor(sam, at)).resolves.toEqual([]);
  });

  it("leaves with an issue in Trash and comes back with it", async () => {
    const at = await start();
    await write(ana, at, "One");
    await ana.ask(endpoints.trashIssue, at, null);
    await expect(newsFor(jay, at)).resolves.toEqual([]);
    await expect(outcome(send(ana, at, "Two"))).resolves.toEqual(missing);
    await expect(
      outcome(sam.call(endpoints.followIssue, at, { following: true })),
    ).resolves.toEqual(missing);
    await ana.ask(endpoints.restoreIssue, at, null);
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana commented: One"]);
  });

  it("has the 50 issues where something happened last, with all that happened there", async () => {
    const workspaceId = await team();
    const mine = { assigneeId: sam.id };
    const oldest = await add(ana, workspaceId, mine);
    const second = await add(ana, workspaceId, mine);
    for (let left = 49; left > 0; left -= 1) {
      await add(ana, workspaceId, mine);
    }
    const numbers = async () =>
      (await inboxOf(sam, oldest)).issues.map(({ issue }) => String(issue.number));
    const before = await numbers();
    expect(before).toHaveLength(50);
    expect(before).not.toContain(oldest.number);
    await write(ana, oldest, "Still open?");
    const [newest] = (await inboxOf(sam, oldest)).issues;
    expect(newest?.issue.number).toBe(Number(oldest.number));
    expect(newest?.items.map(({ kind }) => kind)).toEqual(["comment", "assigned"]);
    await expect(numbers()).resolves.not.toContain(second.number);
    // It can be read although the inbox does not show it.
    await see(sam, second, 1);
    await see(sam, oldest, 2);
    await expect(numbers()).resolves.toHaveLength(49);
  });
});

describe("following", () => {
  it("begins with writing, being assigned or being named", async () => {
    const workspaceId = await team();
    const at = await add(ana, workspaceId, { assigneeId: jay.id });
    const following = async () => {
      const issues = await Promise.all([ana, jay, sam].map((who) => read(who, at)));
      return issues.map((issue) => issue.following);
    };
    await expect(following()).resolves.toEqual([true, true, false]);
    await read(sam, at);
    await see(sam, at, 1);
    await expect(following()).resolves.toEqual([true, true, false]);
    await write(sam, at, "I can do it.");
    await expect(following()).resolves.toEqual([true, true, true]);
    await expect(newsFor(sam, at)).resolves.toEqual([]);
    await write(ana, at, "Great.");
    await expect(newsFor(sam, at)).resolves.toEqual(["Ana commented: Great."]);
  });

  it("ends for good, but whoever is addressed still hears it", async () => {
    const at = await start();
    await write(sam, at, "Here.");
    await write(ana, at, "One");
    await expect(follow(sam, at, false)).resolves.toMatchObject({ following: false });
    await expect(newsFor(sam, at)).resolves.toEqual([]);
    await write(ana, at, "Two");
    await write(sam, at, "I only answer.");
    await move(ana, at, "todo", "done");
    await expect(newsFor(sam, at)).resolves.toEqual([]);

    await write(ana, at, `Please, ${named(sam)}.`);
    await expect(newsFor(sam, at)).resolves.toEqual(["Ana mentioned: Please, @Sam."]);
    const { following, news } = await read(sam, at);
    expect(following).toBe(false);
    await see(sam, at, news);
    await write(ana, at, "Three");
    await expect(newsFor(sam, at)).resolves.toEqual([]);
    await assign(ana, at, null, sam.id);
    await expect(newsFor(sam, at)).resolves.toEqual(["Ana assigned"]);
    await expect(read(sam, at)).resolves.toMatchObject({ following: false });
  });

  it("begins again with Follow, without what happened meanwhile", async () => {
    const at = await start();
    await follow(jay, at, false);
    await write(ana, at, "One");
    await expect(follow(jay, at, true)).resolves.toMatchObject({ following: true });
    await expect(newsFor(jay, at)).resolves.toEqual([]);
    await write(ana, at, "Two");
    await follow(jay, at, true);
    await expect(newsFor(jay, at)).resolves.toEqual(["Ana commented: Two"]);
    await expect(follow(sam, at, true)).resolves.toMatchObject({ following: true, seen: 2 });
  });

  it("does not lock out a first comment that comes at the same time", async () => {
    const at = await start();
    const { waiting } = await holdIssue(at, () =>
      Promise.all([
        sam.call(endpoints.followIssue, at, { following: true }),
        send(ana, at, `You, ${named(sam)}.`),
      ]),
    );
    expect((await waiting).map(({ status }) => status)).toEqual([200, 200]);
    await expect(read(sam, at)).resolves.toMatchObject({ following: true });
  });
});

const remove = (workspaceId: string, { id }: Person) =>
  ana.call(endpoints.removeMember, { workspaceId, userId: id }, null);

describe("someone who leaves", () => {
  it("keeps the name on what they wrote and where they are named, and follows nothing", async () => {
    const at = await start();
    await write(sam, at, "Here.");
    await write(ana, at, `Thanks, ${named(sam)}.`);
    expect((await remove(at.workspaceId, sam)).status).toBe(200);
    expect(commentsOf(await read(ana, at))).toMatchObject([
      { by: { name: "Sam" }, body: "Here." },
      { mentions: [{ userId: sam.id, name: "Sam" }] },
    ]);
    await expect(
      unrestricted((tx) =>
        tx.issueFollower.count({ where: { workspaceId: at.workspaceId, userId: sam.id } }),
      ),
    ).resolves.toBe(0);
    await expect(outcome(send(ana, at, `Again, ${named(sam)}.`))).resolves.toEqual(invalid);
    await expect(newsFor(jay, at)).resolves.toHaveLength(2);
  });

  it.each([
    ["mention", 200],
    ["removal", 400],
  ])("answers a mention by who came first: the %s", async (first, status) => {
    const at = await start();
    const { waiting } = await inScope(
      db,
      { userId: ana.id, workspaceId: at.workspaceId },
      async (tx) => {
        await tx.$queryRaw`
          SELECT 1 FROM "workspace" WHERE "id" = ${at.workspaceId}::uuid FOR UPDATE`;
        const mention = () => send(ana, at, `You, ${named(sam)}.`);
        const removal = () => remove(at.workspaceId, sam);
        const one = first === "mention" ? mention() : removal();
        await untilBlocked(tx, 1);
        const other = first === "mention" ? removal() : mention();
        await untilBlocked(tx, 2);
        return { waiting: first === "mention" ? [one, other] : [other, one] };
      },
    );
    expect((await Promise.all(waiting)).map((response) => response.status)).toEqual([status, 200]);
  });
});

it("another workspace finds no comment, no news and nobody to follow", async () => {
  const at = await start();
  const commentId = await write(jay, at, `Look, ${named(ana)}.`);
  const there = { workspaceId: await found(jay, "Juniper"), number: at.number };
  for (const answer of [
    send(jay, there, "Hello"),
    edit(jay, there, commentId, "Taken"),
    erase(jay, there, commentId),
    jay.call(endpoints.followIssue, there, { following: true }),
    jay.call(endpoints.readIssueNews, there, { through: 1 }),
  ]) {
    await expect(outcome(answer)).resolves.toEqual(missing);
  }
  await write(ana, at, "News for Jay");
  await expect(newsFor(jay, there)).resolves.toEqual([]);
  await expect(newsFor(jay, at)).resolves.toHaveLength(1);
});
