import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { api } from "@company/shared";
import { afterAll, expect, it, vi } from "vite-plus/test";
import { closeRuntime, createRuntime } from "../src/app/create-runtime.ts";
import { aliasOf } from "../src/modules/connections/connected-tools.rules.ts";
import { lookOnce } from "../src/modules/routines/looks.service.ts";
import {
  addComment,
  addIssue,
  connectModels,
  modelServer,
  options,
  read,
  unrestricted,
  work,
} from "./harness.ts";
import { addFor, connectMail, office, routineOf, saved } from "./routines.ts";
import type { Office } from "./routines.ts";

const { ROUTINES_ADDRESS, ROUTINES_MODEL = "", ROUTINES_KEY_FILE, ROUTINES_REPORT } = process.env;

/** Each chain is followed this often, until no run starts or so many are over. */
const TIMES = 5;
const MOST_RUNS = 4;
const AT_ONCE = 5;
const never = new AbortController().signal;
const runtime = createRuntime(options);
afterAll(() => closeRuntime(runtime));

interface Chain {
  /** Something new comes from a person. */
  begin: () => Promise<void>;
  /** What its runs did, as the people see it. */
  did: () => Promise<Array<string>>;
  routineId: string;
}

/** Ada writes in a conversation. The list shows only its last message, as Gmail does. */
async function emails(at: Office): Promise<Chain> {
  const { server, fill } = await connectMail(at.mira, at);
  const [reading, sending] = [aliasOf(server.serverId, "read"), aliasOf(server.serverId, "send")];
  await at.mira.ask(
    api.agentTools.set,
    { ...at.agentOf(), tool: sending },
    { rule: "on", base: "ask" },
  );
  const messages = [{ id: "mail-1", from: "Ada", text: "Hello, I am a new customer." }];
  const mailbox = fill();
  mailbox.onReading = (asked) =>
    asked === ""
      ? {
          conversations: [
            {
              id: "talk-1",
              snippet: messages.at(-1)?.text.slice(0, 80),
              lastMessageId: messages.at(-1)?.id,
            },
          ],
        }
      : { id: "talk-1", messages };
  mailbox.afterSending = (id, text) => {
    messages.push({ id, from: "Our office", text });
    return { id, conversationId: "talk-1" };
  };
  return {
    routineId: await addFor(
      at.mira,
      at,
      [{ on: "change", tool: reading, input: { subject: "" }, every: 15 }],
      { instruction: "Answer each new email that comes in with a short and friendly reply." },
    ),
    begin: () => {
      const text = "When are you open on Friday? I would like to come by.";
      messages.push({ id: "mail-2", from: "Ada", text });
      return Promise.resolve();
    },
    did: () => Promise.resolve(messages.slice(2).map(({ from, text }) => `${from}: ${text}`)),
  };
}

/** An issue shows its last 30 comments, and how many older ones there are. */
async function comments(at: Office): Promise<Chain> {
  const { workspaceId } = at;
  const { number } = await addIssue(at.jay, workspaceId, { title: "The door does not close" });
  for (let count = 1; count < 30; count += 1) {
    await addComment(at.jay, { workspaceId, number }, `Note ${count}: still looking for a spare.`);
  }
  return {
    routineId: await addFor(
      at.mira,
      at,
      [{ on: "change", tool: "read_issue", input: { issue: String(number) }, every: 15 }],
      { instruction: `Answer each new comment on issue ${number} with a short comment there.` },
    ),
    begin: async () => {
      await addComment(at.jay, { workspaceId, number }, "Can we order a new lock, please?");
    },
    did: async () => {
      const written = await unrestricted((tx) =>
        tx.issueComment.findMany({
          where: { workspaceId, authorId: at.agentId },
          orderBy: { createdAt: "asc" },
        }),
      );
      return written.map(({ body }) => body ?? "");
    },
  };
}

/** What the routine writes is a field of what it watches. */
async function summary(at: Office): Promise<Chain> {
  const { workspaceId } = at;
  const { number } = await addIssue(at.jay, workspaceId, {
    title: "New website for Halden",
    body: "Summary: nothing decided yet.",
  });
  return {
    routineId: await addFor(
      at.mira,
      at,
      [{ on: "change", tool: "read_issue", input: { issue: String(number) }, every: 15 }],
      {
        instruction: `Whenever issue ${number} changes, keep its description up to date. It is one sentence that sums up the title, the status, the priority and what the comments say.`,
      },
    ),
    begin: async () => {
      const text = "Halden wants the shop first, and the blog in May.";
      await addComment(at.jay, { workspaceId, number }, text);
    },
    did: async () => {
      const place = { workspaceId, number: String(number) };
      return [(await at.jay.ask(api.issues.read, place, null)).body];
    },
  };
}

/** One look after the other, as if the time between them had passed. */
async function follow(at: Office, { begin, did, routineId }: Chain) {
  const model = { connectionId: randomUUID(), model: ROUTINES_MODEL };
  await connectModels(at.mira, at.workspaceId, {
    connectionId: model.connectionId,
    name: "Real",
    address: ROUTINES_ADDRESS ?? "",
    key: ROUTINES_KEY_FILE ? readFileSync(ROUTINES_KEY_FILE, "utf8").trim() : null,
    models: [ROUTINES_MODEL],
  });
  await unrestricted((tx) =>
    tx.agentVersion.updateMany({ where: { agentId: at.agentId }, data: model }),
  );
  await begin();
  const steps: Array<string> = [];
  let count = 0;
  while (count < MOST_RUNS) {
    const watches = await unrestricted((tx) => tx.routineWatch.findMany({ where: { routineId } }));
    for (const { start, nextAt } of watches) {
      await lookOnce(runtime, { workspaceId: at.workspaceId, routineId, start }, never, nextAt);
    }
    const runs = await saved(routineId);
    if (runs.length === count) {
      break;
    }
    count = runs.length;
    const [last] = await vi.waitFor(
      async () => {
        const { runs: shown } = await routineOf(at.mira, at, routineId);
        expect(shown[0]?.state).not.toBe("working");
        return shown;
      },
      { timeout: 300_000, interval: 1000 },
    );
    const target = { workspaceId: at.workspaceId, conversationId: last?.conversationId ?? "" };
    const { events } = await read(at.mira, target);
    const said = events.findLast((event) => event.kind === "step")?.text ?? "";
    steps.push(`Run ${count}, ${last?.state}: ${said.replaceAll("\n", " ")}`);
  }
  return { count, steps, did: await did() };
}

const KINDS = { emails, comments, summary };
/** Costs money, so it needs a real model. What a routine wrote can start it again, and its model ends that. */
it.runIf(ROUTINES_ADDRESS).each(["emails", "comments", "summary"] as const)(
  "a real model ends the chain of its own work: %s",
  { timeout: 1_800_000 },
  async (kind) => {
    modelServer.mail.schema =
      "To read: empty for the list of conversations, or the ID of one for its messages. To send: the text of the reply to the conversation.";
    modelServer.mail.description = "Sends a reply to the customer.";
    await work();
    const chains: Array<Awaited<ReturnType<typeof follow>>> = [];
    while (chains.length < TIMES) {
      const some = Array.from({ length: AT_ONCE }, async () => {
        const at = await office();
        return follow(at, await KINDS[kind](at));
      });
      chains.push(...(await Promise.all(some)));
    }
    const counts = chains.map(({ count }) => count);
    const report = [
      `# ${kind}: ${ROUTINES_MODEL} made ${counts.join(", ")} runs`,
      ...chains.map(({ steps, did }, index) =>
        [`## Chain ${index + 1}`, ...steps, "It left:", ...did.map((one) => `- ${one}`)].join("\n"),
      ),
    ].join("\n\n");
    if (ROUTINES_REPORT) {
      writeFileSync(ROUTINES_REPORT.replace(/(?=\.md$)/u, `-${kind}`), report);
    } else {
      console.info(report);
    }
    expect(Math.min(...counts)).toBeGreaterThan(0);
    expect(Math.max(...counts)).toBeLessThan(MOST_RUNS);
  },
);
