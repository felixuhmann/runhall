import { randomUUID } from "node:crypto";
import {
  changeObjectiveInput,
  changeProjectInput,
  projectKind,
  projectStatus,
} from "@company/shared";
import type { ProjectKind } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { isProblem } from "../../../platform/problem.ts";
import { linkFields } from "../../tools/links.ts";
import { memberCalled } from "../../tools/people.ts";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { ended, problemsIn } from "../../tools/wording.text.ts";
import { projectWith } from "../by-name.service.ts";
import type { ProjectPlan } from "../change.rules.ts";
import { planProjectChange, saveProjectChange } from "../change.service.ts";
import type { ProjectRow } from "../projects.schemas.ts";
import { recordsOf } from "../projects.service.ts";
import { propertiesOf, sayMilestone, whyNot } from "../projects.text.ts";

const text = z.string().nullable();
const changeInput = z.object({
  kind: projectKind,
  id: z.string(),
  change: z.discriminatedUnion("property", [
    z.object({
      property: z.enum(["name", "summary", "lead", "start", "target", "customer"]),
      to: text,
    }),
    z.object({ property: z.literal("status"), to: projectStatus }),
    z.object({
      property: z.literal("milestone"),
      id: z.string().optional(),
      to: z.object({ name: z.string().optional(), due: z.string().optional() }).nullable(),
    }),
    z.object({ property: z.literal("page"), pageId: z.string() }),
    z.object({ property: z.literal("web"), url: z.string(), title: z.string() }),
    z.object({ property: z.literal("unlink"), id: z.string() }),
    z.object({ property: z.literal("project"), projectId: z.string(), isServed: z.boolean() }),
  ]),
});
type Given = z.output<typeof changeInput>["change"];
type GivenMilestone = Extract<Given, { property: "milestone" }>;
const ofProjects = new Set<Given["property"]>(["milestone", "page", "web", "unlink", "customer"]);

/** Why a project or an objective cannot have this change, or null when it can. */
function whyMisplaced(row: ProjectRow, kind: ProjectKind, change: Given): string | null {
  if (kind === "objective" && ofProjects.has(change.property)) {
    return "Only a project has a customer, milestones and links. An objective has a home and projects.";
  }
  if (kind === "project" && change.property === "project") {
    return "A project has no projects. Change the objective that it serves.";
  }
  return change.property === "milestone" &&
    change.id !== undefined &&
    !row.milestones.some(({ id }) => id === change.id)
    ? `“${row.name}” has no milestone with the ID “${change.id}”. Read the project again.`
    : null;
}

/** A milestone is new without an ID, and what the call leaves out of one stays. */
function asMilestone(row: ProjectRow, { id = randomUUID(), to }: GivenMilestone) {
  const now = row.milestones.find((milestone) => milestone.id === id);
  return {
    property: "milestone",
    id,
    from: now ? { name: now.name, dueOn: now.dueOn } : null,
    to: to && { name: to.name ?? now?.name ?? "", dueOn: to.due ?? now?.dueOn },
  };
}

/** The change with the values of now as what the agent saw. It holds the workspace alone. */
function asChange(row: ProjectRow, given: Given, leadId: string | null) {
  switch (given.property) {
    case "lead":
      return { property: "lead", from: row.leadId, to: leadId };
    case "customer":
      return { ...given, from: row.company?.id ?? null, to: given.to?.trim() ?? null };
    case "start":
      return { ...given, from: row.startOn };
    case "target":
      return { ...given, from: row.targetOn };
    case "name":
    case "summary":
    case "status":
      return { ...given, from: row[given.property] };
    case "milestone":
      return asMilestone(row, given);
    case "page":
      return { property: "link", to: { kind: "page", pageId: given.pageId } };
    case "web":
      return { property: "link", to: { kind: "web", url: given.url, title: given.title } };
    case "unlink":
    case "project":
      return given;
  }
}

/** What a card says about a milestone, a link or a project of an objective. */
async function partIn(
  { projects }: WorkspaceRecords,
  { row, part }: ProjectPlan,
): Promise<Array<{ name: string; value: string }>> {
  if (part === null) {
    return [];
  }
  if (part.property === "milestone") {
    const { id, from, to } = part;
    const losing = row.issues.filter(({ milestoneId }) => to === null && milestoneId === id).length;
    return [
      {
        name: to ? "Milestone" : "No longer a milestone",
        value: [from, to].flatMap((it) => (it ? [sayMilestone(it)] : [])).join(" → "),
      },
      ...(losing > 0 ? [{ name: "Issues that lose it", value: String(losing) }] : []),
    ];
  }
  if (part.property === "project") {
    const project = await projects.find(part.projectId);
    return [
      {
        name: part.isServed ? "Adds the project" : "Removes the project",
        value: project?.name ?? "",
      },
    ];
  }
  return linkFields(part, (await projects.links(row.id)).links);
}

async function planChange(
  call: Call,
  { kind, id: given, change }: z.output<typeof changeInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const row = await projectWith(records, kind, given);
  if (typeof row === "string") {
    return refused(row);
  }
  const misplaced = whyMisplaced(row, kind, change);
  if (misplaced) {
    return refused(misplaced);
  }
  const lead =
    change.property === "lead" && change.to !== null ? await memberCalled(call, change.to) : null;
  if (typeof lead === "string") {
    return refused(lead);
  }
  const { data: input, error } = (
    kind === "project" ? changeProjectInput : changeObjectiveInput
  ).safeParse(asChange(row, change, lead?.userId ?? null));
  if (error) {
    return refused(problemsIn(error));
  }
  const plan = await planProjectChange(records, row, input).catch((error_: unknown) => {
    if (isProblem(error_)) {
      return whyNot(input);
    }
    throw error_;
  });
  if (typeof plan === "string") {
    return refused(plan);
  }
  if (!plan) {
    return `“${row.name}” is already so. Nothing was changed.`;
  }
  const { values, events } = plan;
  const customer = events.find((event) => event.kind === "customer")?.detail;
  const before = { ...row, company: customer?.from ?? row.company };
  const next = {
    ...row,
    ...values,
    lead: "leadId" in values ? lead : row.lead,
    company: customer ? customer.to : row.company,
  };
  const fields = [
    ...propertiesOf(kind).flatMap(({ name, kinds, say }) =>
      events.some((event) => kinds.includes(event.kind))
        ? [{ name, value: `${say(before)} → ${say(next)}` }]
        : [],
    ),
    ...(await partIn(records, plan)),
  ];
  return {
    title: `Change the ${kind} “${row.name}”`,
    content: { kind: "fields", fields },
    // The call names everything else by its ID.
    plan: {
      ids: [
        ...("leadId" in values ? [row.leadId, values.leadId] : []),
        ...(customer ? [customer.from?.id, customer.to?.id] : []),
      ].flatMap((id) => id ?? []),
    },
    run: async () => {
      await saveProjectChange(recordsOf(records, kind), signerOf(call), plan);
      const what = fields.map(({ name, value }) => `${name.toLowerCase()} ${value}`).join(", ");
      return saved({
        text: ended(`Changed the ${kind} “${row.name}”: ${what}`),
        project: { kind, id: row.id, name: next.name },
      });
    },
  };
}

export const changeProject = writes({
  setting: {
    title: "Change projects and objectives",
    about: "Changes one, its milestones and links, or the projects of an objective.",
  },
  description:
    "Changes one thing about a project or an objective for everyone, under your name. Read it first. null clears a summary, lead, customer, start or target. customer is the ID of a company from find_customers. It is that of all issues in the project too. milestone without id adds one and needs a name and a due day. With id it changes what you give, and to: null removes it from its issues too. page links to a page and web to an address. unlink takes the id of a link. Only an objective has project, which adds a project that serves it, or removes it.",
  input: changeInput,
  exclusive: () => true,
  ...prepared(planChange),
});
