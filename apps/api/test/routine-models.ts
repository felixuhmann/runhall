import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { api, runsInWords, whensInWords } from "@company/shared";
import type { Conversation, Routine } from "@company/shared";
import { vi } from "vite-plus/test";
import { aliasOf } from "../src/modules/connections/connected-tools.rules.ts";
import {
  addIssue,
  connectModels,
  found,
  modelServer,
  person,
  pickModel,
  read,
  say,
  startApp,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { addRoutine, connectMail, routineOf } from "./routines.ts";

// What the tests share that ask a real model about routines.

const {
  ROUTINES_ADDRESS: address = "",
  ROUTINES_MODEL: MODEL = "",
  ROUTINES_KEY_FILE: keyFile,
  ROUTINES_REPORT: reportFile,
} = process.env;
/** They cost money, so they run only when someone names a model. */
export const hasModel = address !== "";
/** Each request goes to an agent of its own this often. */
export const TIMES = 3;
const AT_ONCE = 6;
/** All of them at once are too many for one computer. A busy one can still fail in a room. */
export async function askAll<Request, Try>(
  requests: Array<Request>,
  ask: (request: Request) => Promise<Try>,
) {
  const all = Array.from({ length: TIMES }, () => requests).flat();
  const tries: Array<Try> = [];
  while (tries.length < all.length) {
    const some = all.slice(tries.length, tries.length + AT_ONCE);
    tries.push(...(await Promise.all(some.map((one) => ask(one).catch(() => ask(one))))));
  }
  return tries;
}
/** The counts are reported, and nothing fails by them. Each kind has a file of its own. */
export function report(kind: string, tries: Array<{ isRight: boolean }>, parts: Array<string>) {
  const right = tries.filter(({ isRight }) => isRight).length;
  const text = [`${MODEL} did the right thing ${right} of ${tries.length} times.`, ...parts].join(
    "\n\n",
  );
  if (reportFile) {
    writeFileSync(reportFile.replace(/(?=\.md$)/u, kind && `-${kind}`), text);
  } else {
    console.info(text);
  }
}

export const only = <Item>(items: Array<Item>) => (items.length === 1 ? items[0] : undefined);
export type Step = {
  text: string;
  right: (now: { all: Array<Routine>; inTrash: number; answer: string; id: string }) => boolean;
};
export const answerOf = ({ events }: Conversation) =>
  events.findLast((event) => event.kind === "step")?.text ?? "";
/** What the agent did, as the lines of the thread say it. */
export const didIn = ({ events }: Conversation) =>
  events.flatMap((event) =>
    event.kind === "result" && event.change?.kind === "routine" ? [event.change.text] : [],
  );
export const inWords = ({
  name,
  state,
  when,
  answersIn,
  runsLeft,
  instruction,
}: Pick<Routine, "name" | "state" | "when" | "answersIn" | "runsLeft" | "instruction">) =>
  `“${name}”, ${state}, ${whensInWords(when)}, ${answersIn ? "in its thread" : "in new threads"}${runsLeft === null ? "" : `, ${runsInWords(runsLeft)}`}: ${instruction.replaceAll("\n", " ")}`;

export async function desk() {
  // A model on this computer is as good as one elsewhere.
  const options = { privateModelOrigins: [new URL(address).origin, modelServer.origin] };
  const app = startApp(options);
  const jay = await person("Jay", app);
  await jay.ask(api.accounts.setTimeZone, {}, { timeZone: "Europe/Vienna" });
  await work(options);
  modelServer.mail.schema = "Words of the subject. Leave it empty to read all emails.";
  return jay;
}

export async function addMailbox(
  jay: Person,
  at: Parameters<typeof connectMail>[1],
  isWatched: boolean,
) {
  const { server, fill } = await connectMail(jay, at, { kind: "me" });
  fill({ id: "mail-1", from: "Ada", subject: "Invoice of Halden" });
  if (isWatched) {
    const tool = aliasOf(server.serverId, "read");
    await addRoutine(jay, at, {
      name: "New emails",
      instruction: "Tell in one line what each new email is about.",
      when: [{ on: "change", tool, input: { subject: "" }, every: 15 }],
    });
  }
}

/** A workspace of its own, because an agent finds the routines of all others there and adds none twice. */
export async function room(jay: Person) {
  const workspaceId = await found(jay);
  // One of the requests is about it.
  await addIssue(jay, workspaceId, { title: "Pay the invoice of Halden" });
  await jay.ask(api.labels.create, { workspaceId }, { id: randomUUID(), name: "Urgent" });
  const scripted = await pickModel(jay, workspaceId, "teammate");
  const connectionId = randomUUID();
  // So many rooms try the model at once that one of them does not always reach it.
  await vi.waitFor(
    () =>
      connectModels(jay, workspaceId, {
        connectionId,
        name: "Real",
        address,
        key: keyFile ? readFileSync(keyFile, "utf8").trim() : null,
        models: [MODEL],
      }),
    { timeout: 180_000, interval: 2000 },
  );
  const real = { connectionId, model: MODEL };
  const hire = async (kind: "private" | "public" = "private") => {
    const at = { workspaceId, agentId: randomUUID() };
    await jay.ask(api.agents.create, at, {
      skillIds: [],
      name: "Office",
      face: "📎",
      instructions: "Help the office with everyday work.",
      // It only sets up what a request needs.
      model: scripted,
      access: kind === "private" ? { kind } : { kind, reads: [], edits: [] },
    });
    return at;
  };
  const begin = async (at: { workspaceId: string; agentId: string }, question: string) => {
    const target = { workspaceId, conversationId: randomUUID() };
    await jay.ask(api.conversations.ask, target, {
      skills: [],
      files: [],
      agentId: at.agentId,
      shared: false,
      question,
      model: real,
    });
    // One that does not end counts by what it did until then, and does not end the others.
    const first = await untilRun(jay, target, "complete", 300_000).catch(() => read(jay, target));
    return { target, first };
  };
  const routinesOf = async (at: { workspaceId: string; agentId: string }) => {
    const all = await jay.ask(api.routines.listOfAgent, at, null);
    return Promise.all(all.map(({ id }) => routineOf(jay, at, id)));
  };
  const talk = async (
    at: { workspaceId: string; agentId: string },
    steps: Array<Step>,
    id = "",
  ) => {
    const lines: Array<{ text: string; isRight: boolean; answer: string }> = [];
    let target: Target | null = null;
    for (const { text, right } of steps) {
      if (target) {
        await say(jay, target, text);
      } else {
        ({ target } = await begin(at, text));
      }
      const answer = answerOf(await untilRun(jay, target, "complete", 300_000));
      const all = await routinesOf(at);
      const trashed = await jay.ask(api.routines.listTrash, { workspaceId }, null);
      const inTrash = trashed.filter(({ agent }) => agent.id === at.agentId).length;
      lines.push({ text, isRight: right({ all, inTrash, answer, id }), answer });
    }
    return lines;
  };
  return { workspaceId, hire, begin, routinesOf, talk };
}
