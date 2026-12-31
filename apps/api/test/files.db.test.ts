import { randomUUID } from "node:crypto";
import { api, FILE_SIZE_LIMIT } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
  askNew,
  DAY,
  found,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  requestsAbout,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let mira: Person;
let ana: Person;

beforeAll(async () => {
  [mira, ana] = await Promise.all([person("Mira"), person("Ana")]);
  await work();
});

/** Mira owns it, Ana is a member, and both can use a public and Mira's private agent. */
async function team() {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, ana);
  const model = await pickModel(mira, workspaceId, "works");
  const [agentId, payroll] = [randomUUID(), randomUUID()];
  const about = { face: "🛟", instructions: "Help.", model, skillIds: [] };
  await mira.ask(
    api.agents.create,
    { workspaceId, agentId },
    { ...about, name: "Helpdesk", access: { kind: "public", reads: [], edits: [] } },
  );
  await mira.ask(
    api.agents.create,
    { workspaceId, agentId: payroll },
    { ...about, name: "Payroll", access: { kind: "private" } },
  );
  return { workspaceId, agentId, payroll };
}

const sayWith = (
  who: Person,
  target: Awaited<ReturnType<typeof askNew>>,
  text: string,
  files: ReadonlyArray<string>,
  id: string = randomUUID(),
) => who.call(api.conversations.say, target, { id, text, skills: [], files: [...files] });

const download = (who: Person, workspaceId: string, fileId: string) =>
  who.call(api.files.download, { workspaceId, fileId }, null);

describe.concurrent("a file", () => {
  it("goes with a message, and comes back byte for byte", async () => {
    const { workspaceId, payroll } = await team();
    const bytes = new Uint8Array(3 * 1024 * 1024).map((_, index) => index * 7);
    const file = await mira.upload(workspaceId, "Gehälter 2026.xlsx", bytes);
    expect(file).toEqual({ id: file.id, name: "Gehälter 2026.xlsx", size: bytes.length });
    const question = "What is in it " + workspaceId;
    const target = await askNew(mira, workspaceId, question, payroll, [], [file.id]);
    const { events } = await untilRun(mira, target, "complete");
    expect(events[0]).toMatchObject({ kind: "question", files: [file] });
    expect(JSON.stringify(requestsAbout(question).at(-1)?.body)).toContain(
      `[Sent with files: inputs/${file.id.slice(0, 8)}/Gehälter 2026.xlsx (3.1 MB)]`,
    );

    const answer = await download(mira, workspaceId, file.id);
    expect(answer.status).toBe(200);
    expect(Buffer.from(await answer.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
  });

  it("is always a download, and never a page of this origin", async () => {
    const { workspaceId } = await team();
    const page = "<script>alert(document.cookie)</script>";
    const { id } = await mira.upload(workspaceId, "report.html", page);
    const { headers } = await download(mira, workspaceId, id);
    expect(Object.fromEntries(headers)).toMatchObject({
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="report.html"; filename*=UTF-8''report.html`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
    });
  });

  it("may have 25 MB and not one byte more", async () => {
    const { workspaceId } = await team();
    const at = () => ({ workspaceId, fileId: randomUUID() });
    const most = await mira.tryUpload(at(), "most.bin", new Uint8Array(FILE_SIZE_LIMIT));
    expect(most.status).toBe(200);
    await expect(
      outcome(mira.tryUpload(at(), "more.bin", new Uint8Array(FILE_SIZE_LIMIT + 1))),
    ).resolves.toEqual(problem(413, "file_too_large"));
    await expect(
      outcome(mira.send("PUT", `/api/workspaces/${workspaceId}/files/${randomUUID()}`)),
    ).resolves.toEqual(problem(400, "invalid"));
    // Everything else keeps its own limit.
    await expect(
      outcome(
        mira.call(
          api.workspaces.edit,
          { workspaceId },
          {
            name: "x".repeat(1024 * 1024),
            timeZone: "UTC",
            issuePrefix: "FOR",
          },
        ),
      ),
    ).resolves.toEqual(problem(400, "invalid"));
  });

  it("is uploaded once when the request is repeated", async () => {
    const { workspaceId } = await team();
    const at = { workspaceId, fileId: randomUUID() };
    for (const _ of [1, 2]) {
      expect((await mira.tryUpload(at, "a.csv", "Jay,1")).status).toBe(200);
    }
    for (const [name, text] of [
      ["a.csv", "Jay,1,2"],
      ["a.csv", "Jay,2"],
      ["b.csv", "Jay,1"],
    ] as const) {
      await expect(outcome(mira.tryUpload(at, name, text))).resolves.toEqual(
        problem(409, "already_created"),
      );
    }
    await expect(outcome(ana.tryUpload(at, "a.csv", "Jay,1"))).resolves.toEqual(
      problem(409, "already_created"),
    );
    expect((await stored(workspaceId)).files).toHaveLength(1);
  });

  it("belongs to whoever uploaded it until it is sent, and then to the thread", async () => {
    const { workspaceId, agentId } = await team();
    const [first, second] = [
      await mira.upload(workspaceId, "a.csv", "1"),
      await mira.upload(workspaceId, "b.csv", "2"),
    ];
    expect((await download(ana, workspaceId, first.id)).status).toBe(404);
    const shared = { workspaceId, conversationId: randomUUID() };
    const input = { agentId, shared: true, question: "Shared?", skills: [], files: [first.id] };
    await mira.ask(api.conversations.ask, shared, input);
    expect((await download(ana, workspaceId, first.id)).status).toBe(200);

    const onlyMe = await askNew(mira, workspaceId, "Only me?", agentId, [], [second.id]);
    expect((await download(mira, workspaceId, second.id)).status).toBe(200);
    expect((await download(ana, workspaceId, second.id)).status).toBe(404);

    // Nobody sends what someone else uploaded, or what is in another thread already.
    const third = await mira.upload(workspaceId, "c.csv", "3");
    for (const [who, files] of [
      [ana, [third.id]],
      [mira, [second.id]],
      [mira, [randomUUID()]],
    ] as const) {
      await untilRun(mira, shared, "complete");
      await expect(outcome(sayWith(who, shared, "Look", files))).resolves.toEqual(
        problem(409, "file_gone"),
      );
    }
    await expect(read(mira, onlyMe)).resolves.toMatchObject({ earlier: [] });
  });

  it("goes with every kind of message, under a name that is free in the thread", async () => {
    const { workspaceId, agentId } = await team();
    const upload = async () => (await mira.upload(workspaceId, "report.pdf", "x")).id;
    const target = { workspaceId, conversationId: randomUUID() };
    const files = [await upload(), await upload()];
    await mira.ask(api.conversations.ask, target, {
      agentId,
      shared: true,
      question: "Two?",
      skills: [],
      files,
    });
    await untilRun(mira, target, "complete");
    const third = await upload();
    await mira.ask(api.conversations.say, target, {
      id: randomUUID(),
      text: "@Ana look",
      skills: [],
      files: [third],
      mention: { kind: "person", id: ana.id },
    });
    const fourth = await upload();
    const id = randomUUID();
    for (const _ of [1, 2]) {
      await mira.ask(api.conversations.say, target, {
        id,
        text: "Next",
        skills: [],
        files: [fourth],
      });
    }
    await expect(outcome(sayWith(mira, target, "Next", [], id))).resolves.toEqual(
      problem(409, "already_created"),
    );
    const { events } = await untilRun(mira, target, "complete");
    expect(
      events.flatMap((event) =>
        "files" in event ? [[event.kind, event.files.map(({ name }) => name)]] : [],
      ),
    ).toEqual([
      ["question", ["report.pdf", "report 2.pdf"]],
      ["note", ["report 3.pdf"]],
      ["question", ["report 4.pdf"]],
    ]);
  });

  it("goes with one message only when two are sent at the same moment", async () => {
    const { workspaceId, payroll } = await team();
    const { id } = await mira.upload(workspaceId, "a.csv", "1");
    const input = { agentId: payroll, shared: false, question: "Mine?", skills: [], files: [id] };
    const targets = [randomUUID(), randomUUID()].map((it) => ({ workspaceId, conversationId: it }));
    const { sending } = await unrestricted(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "file" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const requests = targets.map((target) =>
        outcome(mira.call(api.conversations.ask, target, input)),
      );
      await untilBlocked(tx, 2);
      return { sending: requests };
    });
    const answers = await Promise.all(sending);
    expect(answers.filter(([status]) => status === 200)).toHaveLength(1);
    expect(answers).toContainEqual(problem(409, "file_gone"));
    const { conversations, files } = await stored(workspaceId);
    expect(files.map(({ conversationId }) => conversationId)).toEqual(
      conversations.map((conversation) => conversation.id),
    );
  });

  it("is not named by a message when it is deleted at the same moment", async () => {
    const { workspaceId, payroll } = await team();
    const { id } = await mira.upload(workspaceId, "a.csv", "1");
    await unrestricted((tx) =>
      tx.file.updateMany({ where: { id }, data: { createdAt: new Date(Date.now() - 2 * DAY) } }),
    );
    const { sending } = await unrestricted(async (tx) => {
      await tx.$executeRaw`SELECT purge_unsent_files()`;
      const target = { workspaceId, conversationId: randomUUID() };
      const input = {
        agentId: payroll,
        shared: false,
        question: "Still?",
        skills: [],
        files: [id],
      };
      const request = outcome(mira.call(api.conversations.ask, target, input));
      await untilBlocked(tx);
      return { sending: request };
    });
    await expect(sending).resolves.toEqual(problem(409, "file_gone"));
    expect((await stored(workspaceId)).conversations).toEqual([]);
  });

  it("goes without words, and names its thread", async () => {
    const { workspaceId, payroll } = await team();
    const first = await mira.upload(workspaceId, "wages.csv", "1");
    const target = await askNew(mira, workspaceId, "", payroll, [], [first.id]);
    await untilRun(mira, target, "complete");
    const { conversations } = await mira.ask(
      api.threads.list,
      { workspaceId },
      { agentId: payroll, place: "active", after: null },
    );
    expect(conversations).toMatchObject([{ question: "wages.csv" }]);

    const next = await mira.upload(workspaceId, "hours.csv", "2");
    const words = { id: randomUUID(), text: "", skills: [], files: [next.id] };
    await mira.ask(api.conversations.say, target, words);
    const { events } = await untilRun(mira, target, "complete");
    expect(events).toContainEqual(expect.objectContaining({ text: "", files: [next] }));
    const names = [first, next].map(({ id, name }) => `inputs/${id.slice(0, 8)}/${name} (1 bytes)`);
    const said = JSON.stringify(requestsAbout(names[1] ?? "").at(-1)?.body);
    for (const name of names) {
      // The model gets the name alone, without empty lines before it.
      expect(said).toContain(`"[Sent with files: ${name}]`);
    }
  });

  it("does not come with Continue, and nothing goes without words and files", async () => {
    const { workspaceId, agentId } = await team();
    const target = { workspaceId, conversationId: randomUUID() };
    const input = { agentId, shared: true, question: "Shared?", skills: [], files: [] };
    await mira.ask(api.conversations.ask, target, input);
    await untilRun(mira, target, "complete");
    const { id } = await mira.upload(workspaceId, "a.csv", "1");
    for (const words of [
      { text: null, files: [id] },
      { text: " ", files: [] },
    ]) {
      await expect(
        outcome(
          mira.call(api.conversations.say, target, { id: randomUUID(), skills: [], ...words }),
        ),
      ).resolves.toEqual(problem(400, "invalid"));
    }
    const next = { workspaceId, conversationId: randomUUID() };
    await expect(
      outcome(mira.call(api.conversations.ask, next, { ...input, question: "" })),
    ).resolves.toEqual(problem(400, "invalid"));
    expect((await download(ana, workspaceId, id)).status).toBe(404);
  });

  it("asks once when the first message is repeated, and refuses it with other files", async () => {
    const { workspaceId, payroll } = await team();
    const target = { workspaceId, conversationId: randomUUID() };
    const { id } = await mira.upload(workspaceId, "a.csv", "1");
    const input = { agentId: payroll, shared: false, question: "Once?", skills: [], files: [id] };
    const conversation = await mira.ask(api.conversations.ask, target, input);
    // The answer can have begun by now.
    const { events } = await mira.ask(api.conversations.ask, target, input);
    expect(events[0]).toEqual(conversation.events[0]);
    await expect(
      outcome(mira.call(api.conversations.ask, target, { ...input, files: [] })),
    ).resolves.toEqual(problem(409, "already_created"));
  });
});
