import type {
  Audience,
  InstallSkillsInput,
  Role,
  SkillPreview,
  SkillSummary,
} from "@company/shared";
import { can } from "@company/shared";
import { isChosen, isSameAudience } from "./skill.ts";
import type { AudienceChoice } from "./skill.ts";

type OfferedSkill = SkillPreview["skills"][number];
type OfferedServer = SkillPreview["servers"][number];
type OfferedPlugin = SkillPreview["plugin"];
/** `review` has a review of its own, and `manual` was added by hand. */
type State = "new" | OfferedSkill["installed"][number]["state"] | "manual";

/** Servers are never Mine: those of a Mine plugin are for everyone. */
export const audienceOfServers = (audience: AudienceChoice): AudienceChoice =>
  audience.kind === "mine" ? { kind: "team" } : audience;

/** Whom it is for before someone chooses. Whoever has it only for themselves updates that one. */
export function firstAudience(
  { skills, plugin }: Pick<SkillPreview, "skills" | "plugin">,
  given: Audience | null,
): Audience {
  const known = [
    ...skills.flatMap(({ installed }) => installed),
    ...(plugin?.gone.filter(({ kind }) => kind === "skill") ?? []),
  ];
  const kinds = new Set(known.map(({ audience }) => audience.kind));
  return given ?? { kind: kinds.has("mine") && !kinds.has("team") ? "mine" : "team" };
}

/** Whether any part of the plugin is there already. An update adds and moves nothing by itself. */
const isUpdate = (plugin: OfferedPlugin, skills: Array<OfferedSkill>, audience: AudienceChoice) =>
  plugin !== null &&
  [
    ...plugin.installed,
    ...plugin.others,
    ...plugin.gone,
    ...skills.flatMap(({ installed }) => installed),
  ].some((it) => isSameAudience(it.audience, audience));

/** The folders that are switched on before someone chooses: the only one, unless it is an update. */
export const firstPicked = (
  { skills, plugin }: Pick<SkillPreview, "skills" | "plugin">,
  audience: AudienceChoice,
) =>
  skills.length === 1 && !isUpdate(plugin, skills, audience) ? skills.map(({ path }) => path) : [];

/** The skills whose names count. That is within one agent, or within the team and what is Mine. */
export const namesakes = (skills: Array<SkillSummary>, audience: AudienceChoice) =>
  skills.filter(
    ({ isArchived, owner }) =>
      !isArchived && (audience.kind === "agent" ? owner?.id === audience.agentId : !owner),
  );

/** How a skill of the preview stands to what is here for this audience. */
export function skillChoice(
  item: OfferedSkill,
  {
    gitHub,
    plugin,
    audience,
    known,
  }: Pick<SkillPreview, "gitHub" | "plugin"> & {
    audience: AudienceChoice;
    /** From `namesakes`. */
    known: Array<SkillSummary>;
  },
) {
  const previous = item.installed.find((it) => isSameAudience(it.audience, audience));
  const current = known.find((skill) => skill.id === previous?.id);
  /** Someone applied the update on this screen, after the preview was made. */
  const isApplied =
    previous?.state === "review" &&
    current?.source.kind === "github" &&
    current.source.commit === gitHub?.commit;
  const state: State = isApplied ? "same" : (previous?.state ?? "new");
  const taken = known.find((skill) => skill.name === item.skill?.name && skill.id !== previous?.id);
  const isElsewhere = plugin !== null && !!previous && previous.plugin !== plugin.name;
  /** It comes back, or into the plugin, as it is here. */
  const isReused = !!previous?.archived || isElsewhere;
  return {
    ...item,
    previous,
    current,
    state,
    /** Another skill that has the name. */
    taken,
    /** It is here without this plugin. */
    isElsewhere,
    isSelectable:
      isChosen(audience) &&
      !!item.skill &&
      !taken &&
      (isReused || state === "new" || state === "changed"),
  };
}
export type SkillChoice = ReturnType<typeof skillChoice>;

export function serverChoice({ installed, ...server }: OfferedServer, audience: AudienceChoice) {
  const ofServers = audienceOfServers(audience);
  const previous = installed.find((it) => isSameAudience(it.audience, ofServers));
  const state: State = previous?.state ?? "new";
  return { ...server, previous, state };
}
export type ServerChoice = ReturnType<typeof serverChoice>;

export const canAddServers = (audience: AudienceChoice, role: Role) =>
  audience.kind === "agent" ? isChosen(audience) : can(role, "servers.manage");

/** What is switched on, as the server takes it. `ids` has one for each folder that is new. */
export const installInput = (
  from: InstallSkillsInput["from"],
  audience: Audience,
  skills: Array<SkillChoice>,
  servers: Array<ServerChoice>,
  ids: ReadonlyMap<string, string>,
): InstallSkillsInput => ({
  from,
  audience,
  servers: servers.map(({ name, previous }) => ({
    name,
    base: previous ? { id: previous.id, address: previous.address } : null,
  })),
  skills: skills.map(({ path, previous }) => ({
    id: previous?.id ?? ids.get(path) ?? "",
    path,
    base: previous?.version ?? null,
  })),
});

const states: Record<State, string> = {
  new: "New",
  changed: "Changed",
  review: "Changed",
  same: "Same",
  manual: "Added by hand · Use the plugin instead",
};
export const describeState = (state: State) => states[state];

/** How a skill stands to what is here, in a few words. */
export function describeChoice({ isElsewhere, previous, state }: SkillChoice): string {
  if (isElsewhere && previous?.plugin) {
    return `Part of ${previous.plugin} · Switch on to move it here`;
  }
  if (previous?.archived) {
    return "Archived · Install to restore";
  }
  return isElsewhere ? "Installed without this plugin" : describeState(state);
}

/** What switching a skill on does, as the name of its switch. */
export function labelOfSwitch(name: string, { isElsewhere, previous }: SkillChoice): string {
  if (isElsewhere && previous?.plugin) {
    return `Move ${name} here from ${previous.plugin}`;
  }
  if (previous?.archived) {
    return "Restore " + name;
  }
  if (isElsewhere) {
    return `Make ${name} part of this plugin`;
  }
  return previous ? "Apply update to " + name : `Install ${name}`;
}
