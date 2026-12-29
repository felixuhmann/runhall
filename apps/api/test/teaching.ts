import { randomUUID } from "node:crypto";
import type { RecordedAction } from "@company/computer";
import { endpoints } from "@company/shared";
import type { Recording } from "@company/shared";
import { setTimeout as sleep } from "node:timers/promises";
import { agentWithComputer, controlServer, giveComputer } from "./control-server.ts";
import { askNew, modelServer, person, pickModel, unrestricted } from "./harness.ts";
import type { Person } from "./harness.ts";

export const url = "https://shop.example/order";

export const typing = (name: string, value: string | null): RecordedAction => ({
  kind: "type",
  url,
  target: { role: "input", name },
  value,
});
/** What a person does in a shop. `customer` also tells the scripted model what to do. */
export const ordering = (customer = "Jay"): Array<RecordedAction> => [
  { kind: "navigate", url },
  typing("Customer", customer),
  typing("Password", null),
  { kind: "click", url, target: { role: "button", name: "Send order" } },
];

export async function shop(model = "follows") {
  const owner = await person("Mira");
  const computer = await controlServer();
  computer.show(ordering(), "Order sent");
  const { workspaceId, agentId } = await agentWithComputer(owner, computer, model);
  const thread = await askNew(owner, workspaceId, "Begin", agentId);
  return {
    owner,
    computer,
    workspaceId,
    agentId,
    thread,
    take: { ...thread, recordingId: randomUUID() },
  };
}
export type Shop = Awaited<ReturnType<typeof shop>>;

/** What a model on a device gives to `save_draft`. */
export const savedDraft = {
  name: "send-order",
  description: "Sends an order.",
  inputs: [],
  steps: [{ do: "Send it.", person: false }],
  worked: "It says Order sent.",
  openPoints: [],
  question: null,
};

export async function teach(
  { owner, computer, take }: Pick<Shop, "owner" | "computer" | "take">,
  customer?: string,
) {
  computer.show(ordering(customer), "Order sent");
  await owner.ask(endpoints.startRecording, take, null);
  return owner.ask(endpoints.finishRecording, take, null);
}

/** A shared thread of an agent that everyone uses, with its computer. */
export const publicThread = async (owner: Person, workspaceId: string, port: number) => {
  const agentId = randomUUID();
  await owner.ask(
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      name: "Helpdesk",
      face: "🛟",
      instructions: "Help.",
      model: await pickModel(owner, workspaceId, "follows"),
      skillIds: [],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  await giveComputer({ workspaceId, agentId, userId: null }, port);
  const conversationId = randomUUID();
  await owner.ask(
    endpoints.ask,
    { workspaceId, conversationId },
    { agentId, shared: true, question: "Start", files: [], skills: [] },
  );
  return { workspaceId, conversationId };
};

type Draft = Recording["draft"];
const isIn = <State extends Draft["state"]>(
  draft: Draft,
  state: State,
): draft is Extract<Draft, { state: State }> => draft.state === state;

/** Never answers the next request with these words. Resolves once it is there. */
export const holdRequest = (words: string) =>
  new Promise<void>((resolve) => {
    modelServer.holdNext(
      ({ messages }) => JSON.stringify(messages).includes(words),
      () => {
        resolve();
        return Promise.withResolvers<void>().promise;
      },
    );
  });

export async function untilDraft<State extends Draft["state"]>(
  who: Person,
  take: Shop["take"],
  state: State,
) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const { draft } = await who.ask(endpoints.recording, take, null);
    if (isIn(draft, state)) {
      return draft;
    }
    if (draft.state !== "writing" || Date.now() > deadline) {
      throw new Error(`The draft is ${draft.state}, not ${state}`);
    }
    await sleep(50);
  }
}

export const recordingsLeft = (id: string) =>
  unrestricted((tx) => tx.recording.count({ where: { id } }));

export const tokensUsed = async (workspaceId: string) => {
  const rows = await unrestricted((tx) => tx.modelUsage.findMany({ where: { workspaceId } }));
  return rows.reduce((sum, { tokensIn, tokensOut }) => sum + tokensIn + tokensOut, 0);
};
