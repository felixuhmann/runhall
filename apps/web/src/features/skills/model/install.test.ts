import type { SkillPreview, SkillSummary } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import {
  audienceOfServers,
  canAddServers,
  describeChoice,
  firstAudience,
  firstPicked,
  installInput,
  labelOfSwitch,
  namesakes,
  serverChoice,
  skillChoice,
} from "./install.ts";

type Offered = SkillPreview["skills"][number];
type Installed = Offered["installed"][number];
type Plugin = NonNullable<SkillPreview["plugin"]>;

const team = { kind: "team" } as const;
const mine = { kind: "mine" } as const;
const desk = { kind: "agent", agentId: "desk" } as const;
const here = (more: Partial<Installed> = {}): Installed => ({
  id: "old",
  version: 2,
  audience: team,
  archived: false,
  plugin: null,
  state: "same",
  ...more,
});
const offered = (...installed: Array<Installed>): Offered => ({
  path: "reports",
  problem: null,
  installed,
  skill: {
    name: "reports",
    description: "Writes reports",
    requires: [],
    body: "",
    details: [],
    files: [],
    skipped: [],
    warnings: [],
  },
});
const plugin = (more: Partial<Plugin> = {}): Plugin => ({
  name: "office",
  installed: [],
  others: [],
  gone: [],
  ...more,
});
const place = { owner: "acme", repo: "skills", ref: "main", path: "reports" };
const at = (commit: string) => ({ kind: "github" as const, ...place, commit, latest: null });
const agent = (id: string) => ({ id, name: id, face: "" });
const skill = (more: Partial<SkillSummary> = {}): SkillSummary => ({
  id: "old",
  name: "reports",
  description: "Writes reports",
  requires: [],
  agents: [],
  canEdit: true,
  forAll: false,
  isArchived: false,
  isMine: false,
  maker: null,
  owner: null,
  plugin: null,
  source: at("first"),
  version: 2,
  by: "Mira",
  at: "2026-01-01T00:00:00.000Z",
  ...more,
});
const gitHub = { source: { ...place, target: "tree" as const }, commit: "second" };
const alone = { gitHub, plugin: null, audience: team, known: [] };

describe("whom an offer is for", () => {
  it("is the team, unless someone has it only for themselves", () => {
    expect(firstAudience({ skills: [offered()], plugin: null }, null)).toEqual(team);
    const own = offered(here({ audience: mine }));
    expect(firstAudience({ skills: [own], plugin: null }, null)).toEqual(mine);
    expect(firstAudience({ skills: [own, offered(here())], plugin: null }, null)).toEqual(team);
    expect(firstAudience({ skills: [own], plugin: null }, desk)).toEqual(desk);
  });

  it("counts a skill that a plugin no longer has, and not a server", () => {
    const gone = (kind: "skill" | "server") =>
      plugin({ gone: [{ id: "x", name: "x", kind, audience: mine }] });
    expect(firstAudience({ skills: [], plugin: gone("skill") }, null)).toEqual(mine);
    expect(firstAudience({ skills: [], plugin: gone("server") }, null)).toEqual(team);
  });

  it("is never Mine for servers", () => {
    expect(audienceOfServers(mine)).toEqual(team);
    expect(audienceOfServers(desk)).toEqual(desk);
  });
});

it("switches on the only skill, but nothing of an update", () => {
  const picked = (skills: Array<Offered>, of: Plugin | null = null) =>
    firstPicked({ skills, plugin: of }, team);
  expect(picked([offered()])).toEqual(["reports"]);
  expect(picked([offered(here())])).toEqual(["reports"]);
  expect(picked([offered(), offered()])).toEqual([]);
  expect(picked([offered()], plugin())).toEqual(["reports"]);
  expect(picked([offered(here())], plugin())).toEqual([]);
  expect(picked([offered(here({ audience: mine }))], plugin())).toEqual(["reports"]);
  expect(picked([offered()], plugin({ others: [{ name: "old", audience: team }] }))).toEqual([]);
});

it("counts a name only within one agent, or within the team and what is Mine", () => {
  const all = [
    skill({ id: "team" }),
    skill({ id: "mine", isMine: true }),
    skill({ id: "archived", isArchived: true }),
    skill({ id: "desk", owner: agent("desk") }),
    skill({ id: "other", owner: agent("other") }),
  ];
  const idsFor = (audience: Parameters<typeof namesakes>[1]) =>
    namesakes(all, audience).map(({ id }) => id);
  expect(idsFor(team)).toEqual(["team", "mine"]);
  expect(idsFor(desk)).toEqual(["desk"]);
  expect(idsFor({ kind: "agent", agentId: null })).toEqual([]);
});

describe("a skill that is offered", () => {
  it("can be installed when it is new or changed", () => {
    expect(skillChoice(offered(), alone)).toMatchObject({ state: "new", isSelectable: true });
    const changed = skillChoice(offered(here({ state: "changed" })), alone);
    expect(changed).toMatchObject({ state: "changed", isSelectable: true });
    expect(skillChoice(offered(here()), alone).isSelectable).toBe(false);
    const broken = { ...offered(), skill: null };
    expect(skillChoice(broken, alone).isSelectable).toBe(false);
    const nobody = { ...alone, audience: { kind: "agent", agentId: null } as const };
    expect(skillChoice(offered(), nobody).isSelectable).toBe(false);
  });

  it("is refused when another skill has the name", () => {
    const other = skill({ id: "other" });
    expect(skillChoice(offered(), { ...alone, known: [other] })).toMatchObject({
      taken: { id: "other" },
      isSelectable: false,
    });
    const own = skillChoice(offered(here({ state: "changed" })), { ...alone, known: [skill()] });
    expect(own).toMatchObject({ taken: undefined, isSelectable: true });
  });

  it("is the same once someone applied its update here", () => {
    const review = offered(here({ state: "review" }));
    const before = skillChoice(review, { ...alone, known: [skill()] });
    expect(before).toMatchObject({ state: "review", isSelectable: false });
    const applied = skill({ source: at("second") });
    expect(skillChoice(review, { ...alone, known: [applied] }).state).toBe("same");
  });

  it("comes back or moves into the plugin as it is here, and says so", () => {
    const back = skillChoice(offered(here({ archived: true })), alone);
    expect(back.isSelectable).toBe(true);
    expect([describeChoice(back), labelOfSwitch("reports", back)]).toEqual([
      "Archived · Install to restore",
      "Restore reports",
    ]);
    const inPlugin = { ...alone, plugin: plugin() };
    const loose = skillChoice(offered(here()), inPlugin);
    expect(loose).toMatchObject({ isElsewhere: true, isSelectable: true });
    expect([describeChoice(loose), labelOfSwitch("reports", loose)]).toEqual([
      "Installed without this plugin",
      "Make reports part of this plugin",
    ]);
    const other = skillChoice(offered(here({ plugin: "desk", archived: true })), inPlugin);
    expect([describeChoice(other), labelOfSwitch("reports", other)]).toEqual([
      "Part of desk · Switch on to move it here",
      "Move reports here from desk",
    ]);
    const part = skillChoice(offered(here({ plugin: "office" })), inPlugin);
    expect(part).toMatchObject({ isElsewhere: false, isSelectable: false });
  });

  it("says what its switch does", () => {
    const [fresh, changed] = [offered(), offered(here({ state: "changed" }))].map((item) =>
      skillChoice(item, alone),
    );
    expect(fresh && [describeChoice(fresh), labelOfSwitch("reports", fresh)]).toEqual([
      "New",
      "Install reports",
    ]);
    expect(changed && [describeChoice(changed), labelOfSwitch("reports", changed)]).toEqual([
      "Changed",
      "Apply update to reports",
    ]);
  });
});

it("finds the server that a plugin brought for the same people", () => {
  const server = {
    name: "mail",
    address: "https://new.example",
    installed: [
      { id: "a", address: "https://old.example", audience: team, state: "changed" as const },
    ],
  };
  expect(serverChoice(server, mine)).toMatchObject({ state: "changed", previous: { id: "a" } });
  expect(serverChoice(server, desk)).toMatchObject({ state: "new", previous: undefined });
});

it("lets whoever manages servers add one for everyone, and others only for an agent", () => {
  expect(canAddServers(team, "admin")).toBe(true);
  expect(canAddServers(team, "member")).toBe(false);
  expect(canAddServers(desk, "member")).toBe(true);
  expect(canAddServers({ kind: "agent", agentId: null }, "owner")).toBe(false);
});

it("sends the version that was on screen, and an ID for what is new", () => {
  const from = { kind: "upload" as const, files: [] };
  const old = skillChoice(offered(here({ state: "changed" })), alone);
  const fresh = { ...skillChoice(offered(), alone), path: "new" };
  const server = serverChoice({ name: "mail", address: "https://a.example", installed: [] }, team);
  const ids = new Map([["new", "fresh-id"]]);
  expect(installInput(from, team, [old, fresh], [server], ids)).toEqual({
    from,
    audience: team,
    servers: [{ name: "mail", base: null }],
    skills: [
      { id: "old", path: "reports", base: 2 },
      { id: "fresh-id", path: "new", base: null },
    ],
  });
});
