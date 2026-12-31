// What a model really gets, put together by a run: the instructions with what connected servers add,
// and every tool. pins.test.ts has the parts alone. These snapshots show how they are joined.
import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { ThreadModel } from "@company/shared";
import { beforeAll, expect, it } from "vite-plus/test";
import { z } from "zod";
import { dockerClient } from "../src/platform/docker.ts";
import { controlServer, giveComputer, NO_DOCKER } from "./control-server.ts";
import { bareDesk, listen, stepOf } from "./devices.ts";
import {
  askNew,
  found,
  modelServer,
  person,
  pickModel,
  requestsAbout,
  untilRun,
  work,
} from "./harness.ts";
import { renaming } from "./names.ts";
import builtIn from "./pins/tools.json" with { type: "json" };
import { shop, teach, untilDraft } from "./teaching.ts";

const { origin } = await listen();
beforeAll(async () => {
  await work({}, dockerClient(NO_DOCKER));
});

/** The names of tools have a part of these. */
const MAIL = "0190a8f0-0000-7000-8000-00000000000a";
const POST = "0190a8f0-0000-7000-8000-00000000000b";

interface Offered {
  name: string;
  description?: string | undefined;
  input: unknown;
}
const chat = z.looseObject({
  messages: z.array(z.looseObject({ role: z.string(), content: z.unknown() })),
  tools: z
    .array(
      z.object({
        type: z.literal("function"),
        function: z.strictObject({
          name: z.string(),
          description: z.string().optional(),
          parameters: z.unknown(),
        }),
      }),
    )
    .default([]),
});

/** The time is written into the instructions. */
const NOW = /(?<=When you began this reply, it was ).+?(?= in the time zone)/gu;

/** The order of the names in an object says nothing, and the database keeps another one. */
const sorted = (value: unknown) =>
  JSON.stringify(value, (_, its: unknown) =>
    typeof its === "object" && its !== null && !Array.isArray(its)
      ? Object.fromEntries(Object.entries(its).toSorted(([one], [other]) => (one < other ? -1 : 1)))
      : its,
  );

/** Words as they are, the names of the tools in their order, and in full those that tools.json has not. */
function written(instructions: string, rest: object, tools: Array<Offered>) {
  const known = new Map(builtIn.map((tool) => [tool.name, tool]));
  const asKnown = ({ name, description, input }: Offered) =>
    sorted([known.get(name)?.description, known.get(name)?.input]) === sorted([description, input]);
  return [
    "##### instructions",
    instructions.replaceAll(NOW, "<now>"),
    "##### request",
    JSON.stringify(rest, null, 2),
    "##### tools in order",
    tools.map(({ name }) => name).join("\n"),
    "##### tools that are not in tools.json like this",
    JSON.stringify(
      tools.filter((tool) => !asKnown(tool)),
      null,
      2,
    ),
    "",
  ].join("\n");
}

/** The first request about these words. */
function requestAbout(words: string) {
  const { messages, tools, ...rest } = chat.parse(requestsAbout(words)[0]?.body);
  const [system, ...others] = messages;
  expect(system?.role).toBe("system");
  return written(
    String(system?.content),
    { ...rest, messages: others },
    tools.map(({ function: { name, description, parameters } }) => ({
      name,
      description,
      input: parameters,
    })),
  );
}

/** An agent with tools of two servers, of which one has lost its account. */
async function withServers() {
  const owner = await person("Mira");
  const workspaceId = await found(owner);
  const agentId = randomUUID();
  await owner.ask(
    api.agents.create,
    { workspaceId, agentId },
    {
      name: "Research",
      face: "📊",
      instructions: "Prepare the report.",
      model: await pickModel(owner, workspaceId, "teammate"),
      skillIds: [],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  const workspace = { kind: "workspace" } as const;
  const revisionOf = async (serverId: string) => {
    const servers = await owner.ask(api.toolServers.list, { workspaceId }, null);
    return servers.find(({ id }) => id === serverId)?.accounts[0]?.revision ?? null;
  };
  const connect = async (serverId: string) => {
    await owner.ask(
      api.toolServers.connect,
      { workspaceId, serverId },
      {
        owner: workspace,
        returnTo: `/w/${workspaceId}/connections/mcp-servers`,
        revision: await revisionOf(serverId),
        label: "Team mailbox",
        requestId: randomUUID(),
        method: { kind: "key", key: "team-key" },
      },
    );
  };
  for (const [serverId, name] of [
    [MAIL, "Mail"],
    [POST, "Post"],
  ] as const) {
    await owner.ask(
      api.toolServers.add,
      { workspaceId, serverId },
      { name, address: modelServer.origin + "/mail", agentId: null, headers: {} },
    );
    await connect(serverId);
  }
  /** Gives the agent every tool that the servers have now. */
  const choose = async (base: number) => {
    const servers = await owner.ask(api.toolServers.listOfAgent, { workspaceId, agentId }, null);
    const tools = servers.flatMap(({ id, accounts }) =>
      (accounts[0]?.tools ?? []).map((tool) => ({ ...tool, serverId: id })),
    );
    await owner.ask(api.toolServers.setToolsOfAgent, { workspaceId, agentId }, { base, tools });
  };
  const rename = renaming(
    new Map([
      [workspaceId, "workspace"],
      [agentId, "Research"],
    ]),
  );
  /** What the model gets for these words, without what is new in every run. */
  const requestFor = async (words: string) => {
    const target = await askNew(
      owner,
      workspaceId,
      words + ' Calls: [{"name":"list_agents","input":{}}]',
      agentId,
    );
    await untilRun(owner, target, "complete");
    return rename(requestAbout(words)).replaceAll(/(?<=postage@)[0-9a-f]{12}/gu, "<connection>");
  };
  return { owner, workspaceId, connect, choose, revisionOf, requestFor };
}

it("a run with connected tools and skills of a server", { timeout: 120_000 }, async () => {
  modelServer.mail.skills = true;
  const { owner, workspaceId, connect, choose, revisionOf, requestFor } = await withServers();
  await choose(1);
  await owner.ask(
    api.toolServers.changeAccount,
    { workspaceId, serverId: POST },
    {
      owner: { kind: "workspace" },
      revision: (await revisionOf(POST)) ?? "",
      action: { kind: "revoke" },
    },
  );
  await expect(await requestFor("With a few tools.")).toMatchFileSnapshot(
    "pins/request-connected.txt",
  );

  // With this many words in their definitions, the model has to look for them.
  modelServer.mail.schema = "a".repeat(22_000);
  await connect(MAIL);
  await choose(2);
  await expect(await requestFor("With many tools.")).toMatchFileSnapshot("pins/request-search.txt");
});

it("a turn of Codex on the computer of a person", { timeout: 120_000 }, async () => {
  const { mira, workspaceId, agentId, deviceId, line } = await bareDesk(origin);
  const computer = await controlServer();
  await giveComputer({ workspaceId, agentId, userId: mira.id }, computer.port);
  const picked = { deviceId, harness: "codex", model: "bare" } satisfies ThreadModel;
  line.send({
    type: "report",
    harnesses: [
      {
        state: "ready",
        harness: "codex",
        pays: "plan",
        plan: null,
        limits: null,
        models: [{ name: "bare", title: "bare", contextWindow: null }],
      },
    ],
  });
  const target = { workspaceId, conversationId: randomUUID() };
  await expect
    .poll(async () => JSON.stringify(await mira.ask(api.models.listChoices, { workspaceId }, null)))
    .toContain('"codex"');
  await mira.ask(endpoints.ask, target, {
    agentId,
    shared: false,
    question: "Look",
    files: [],
    skills: [],
    model: picked,
  });
  const { begin, say } = await line.begin();
  const { instructions, tools, ...rest } = begin;
  const rename = renaming(
    new Map([
      [workspaceId, "workspace"],
      [agentId, "Helper"],
      [target.conversationId, "thread"],
    ]),
  );
  const offered = tools.map(({ name, description, inputSchema: input }) => ({
    name,
    description,
    input,
  }));
  await expect(rename(written(instructions, rest, offered))).toMatchFileSnapshot(
    "pins/request-codex.txt",
  );
  say(2, stepOf("I see it."));
  await untilRun(mira, target, "complete");
});

it("the draft of a skill", { timeout: 120_000 }, async () => {
  const place = await shop();
  await untilRun(place.owner, place.thread, "complete");
  const customer = "Jay of the snapshot";
  await teach(place, customer);
  await untilDraft(place.owner, place.take, "ready");
  await expect(renaming(new Map())(requestAbout(customer))).toMatchFileSnapshot(
    "pins/request-draft.txt",
  );
});
