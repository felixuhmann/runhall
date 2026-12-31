import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { api, endpoints } from "@company/shared";
import type { Audience, PickedModel, PreviewSkillsInput } from "@company/shared";
import { zipSync } from "fflate";
import type { Zippable } from "fflate";
import { z } from "zod";
import { found, join, modelServer, person, pickModel } from "./harness.ts";
import type { Person } from "./harness.ts";

export const base64 = (value: string | Uint8Array) => Buffer.from(value).toString("base64");

export const markdown = (name: string, body = "Go", description = `Writes the ${name}`) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n${body}`;

export const written = (name: string, body = "Go") => ({
  name,
  description: `Writes the ${name}`,
  body,
});

/** An owner and a member, with the scripted model that loads skills. */
export async function skillTeam(model = "skilled") {
  const [mira, jay] = await Promise.all([person("Mira"), person("Jay")]);
  const workspaceId = await found(mira);
  await join(mira, workspaceId, jay);
  return { mira, jay, workspaceId, model: await pickModel(mira, workspaceId, model) };
}

export async function addSkill(
  author: Person,
  workspaceId: string,
  name: string,
  {
    files = {},
    ...change
  }: {
    body?: string;
    description?: string;
    audience?: Audience;
    files?: Record<string, string | Uint8Array>;
  } = {},
) {
  const target = { workspaceId, skillId: randomUUID() };
  await author.ask(endpoints.createSkill, target, {
    ...written(name),
    audience: { kind: "team" },
    ...change,
    files: Object.entries(files).map(([path, content]) => ({
      path,
      content: base64(content),
      isExecutable: false,
    })),
  });
  return target;
}

/** Installs what the preview shows: every part, or only the named ones. */
export async function installFrom(
  person: Person,
  workspaceId: string,
  from: PreviewSkillsInput,
  { audience = { kind: "team" }, only }: { audience?: Audience; only?: Array<string> } = {},
) {
  const shown = await person.ask(endpoints.previewSkills, { workspaceId }, from);
  const source = from.kind === "upload" ? from : shown.gitHub && { ...from, ...shown.gitHub };
  if (!source) {
    throw new Error("The preview names no commit");
  }
  const wanted = (name: string) => !only || only.includes(name);
  const isHere = (it: { audience: Audience }) => isDeepStrictEqual(it.audience, audience);
  // Servers are never Mine: those of a Mine plugin are for everyone.
  const isServerHere = (it: { audience: Audience }) =>
    audience.kind === "mine" ? it.audience.kind === "team" : isHere(it);
  return person.ask(
    endpoints.installSkills,
    { workspaceId },
    {
      from: source,
      audience,
      skills: shown.skills
        .filter(({ skill }) => skill && wanted(skill.name))
        .map(({ path, installed }) => {
          const known = installed.find(isHere);
          return { path, id: known?.id ?? randomUUID(), base: known?.version ?? null };
        }),
      servers: shown.servers
        .filter(({ name }) => wanted(name))
        .map(({ name, installed }) => {
          const known = installed.find(isServerHere);
          return { name, base: known ? { id: known.id, address: known.address } : null };
        }),
    },
  );
}

export async function addAgent(
  maker: Person,
  workspaceId: string,
  model: PickedModel | null,
  skillIds: Array<string> = [],
  kind: "private" | "public" = "private",
  name = "Helper",
) {
  const agentId = randomUUID();
  await maker.ask(
    api.agents.create,
    { workspaceId, agentId },
    {
      name,
      face: "🛟",
      instructions: "Help.",
      model,
      skillIds,
      access: kind === "public" ? { kind, reads: [], edits: [] } : { kind },
    },
  );
  return agentId;
}

export const upload = (files: Record<string, string | Uint8Array>) => ({
  kind: "upload" as const,
  files: Object.entries(files).map(([path, content]) => ({ path, content: base64(content) })),
});

export const zipOf = (files: Record<string, string | Uint8Array>) => {
  const content: Zippable = Object.fromEntries(
    Object.entries(files).map(([path, value]) => [path, Buffer.from(value)]),
  );
  return upload({ "skill.zip": zipSync(content) });
};

const mail = modelServer.origin + "/mail/guest";
const schema = "https://agent-plugins.org/schemas/1.1.0/";
/** The files of a plugin with these skills, by folder and text, and these servers. */
export const pluginFiles = (
  name: string,
  skills: Record<string, string>,
  servers: Array<string> = [],
) => ({
  "plugin.json": JSON.stringify({ name, $schema: schema + "plugin.schema.json" }),
  ...(servers.length && {
    "mcp.json": JSON.stringify({
      $schema: schema + "mcp.schema.json",
      mcpServers: Object.fromEntries(
        servers.map((server) => [server, { type: "streamable-http", url: mail }]),
      ),
    }),
  }),
  ...Object.fromEntries(
    Object.entries(skills).map(([folder, text]) => [
      `skills/${folder}/SKILL.md`,
      markdown(folder, text),
    ]),
  ),
});

export const listed = async (reader: Person, workspaceId: string) =>
  (await reader.ask(endpoints.skills, { workspaceId }, null))
    .filter(({ isArchived }) => !isArchived)
    .map(({ name }) => name);

export const unique = () => "s" + randomUUID().slice(0, 8);

const sent = z.object({
  messages: z.array(z.looseObject({ role: z.string(), content: z.unknown() })),
  tools: z.array(z.object({ function: z.object({ name: z.string() }) })).default([]),
});
export const requestsOf = (question: string) =>
  modelServer.requests
    .filter(({ body }) => (JSON.stringify(body) ?? "").includes(question))
    .map(({ body }) => sent.parse(body))
    .filter(({ messages }) => messages[0]?.role === "system");
/** The tools that the first request about this offered. */
export const toolsFor = (question: string) =>
  requestsOf(question)[0]?.tools.map(({ function: { name } }) => name);
export const lastTool = (question: string) =>
  String(
    requestsOf(question)
      .at(-1)
      ?.messages.findLast(({ role }) => role === "tool")?.content,
  );
export const listOf = (question: string) =>
  requestsOf(question).map(
    ({ messages }) => /<skills>[^]*<\/skills>/u.exec(String(messages[0]?.content))?.[0] ?? "",
  );

export const edit = async (
  editor: Person,
  target: { workspaceId: string; skillId: string },
  body: string,
) => {
  const { newest } = await editor.ask(endpoints.skill, target, null);
  return editor.ask(endpoints.saveSkill, target, {
    name: newest.name,
    description: newest.description,
    body,
    base: newest.number,
    reason: "",
    files: newest.files.map(({ path, isExecutable }) => ({ path, content: null, isExecutable })),
  });
};
