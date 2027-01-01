import { randomUUID } from "node:crypto";
import {
  NO_OWNER,
  closeDealInput,
  dealState,
  describeDealClash,
  followUpsIn,
  formatValue,
  issueKey,
  lostReason,
  lostReasonName,
  noLead,
  relationshipName,
  sawOf,
} from "@company/shared";
import type { CloseDealInput, IssueSummary, Losing, Winning } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { isProblem } from "../../../platform/problem.ts";
import { issueNumberIn } from "../../issues/by-name.service.ts";
import { allIssues } from "../../issues/list.service.ts";
import { noProjectCalled } from "../../projects/projects.text.ts";
import { memberCalled } from "../../tools/people.ts";
import { idsIn, prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { listOf, problemsIn } from "../../tools/wording.text.ts";
import { NO_CENTS, hundredths, isAmount } from "../amounts.rules.ts";
import { dealWith } from "../by-name.service.ts";
import { checkClosing, setClosed } from "../closing.service.ts";
import { text } from "../deals.schemas.ts";
import type { DealRow } from "../deals.schemas.ts";
import { todayAt } from "../deals.service.ts";

const amount = z.number().nullable();
const input = z.object({
  id: z.string(),
  to: dealState,
  on: z.string().optional(),
  once: amount.optional(),
  monthly: amount.optional(),
  startsOn: text.optional(),
  endsOn: text.optional(),
  project: z
    .object({
      id: z.string().optional(),
      name: z.string().optional(),
      lead: text.optional(),
      target: text.optional(),
      withDescription: z.boolean().optional(),
      withLinks: z.boolean().optional(),
    })
    .nullable()
    .optional(),
  followUps: z
    .array(z.object({ key: z.string(), then: z.enum(["done", "move", "cancel", "leave"]) }))
    .optional(),
  makeCustomer: z.boolean().optional(),
  reason: lostReason.optional(),
  note: text.optional(),
});
type Given = z.output<typeof input>;
interface Field {
  name: string;
  value: string;
}

/** Which open follow-ups change and how, or why one of them cannot. */
function chosenFollowUps(
  { followUps = [], to }: Given,
  open: ReadonlyArray<IssueSummary>,
  prefix: string,
): Array<{ number: number; then: string }> | string {
  const chosen = [];
  for (const { key, then } of followUps) {
    const issue = open.find(({ number }) => number === issueNumberIn(key, prefix));
    if (!issue) {
      const keys = open.map(({ number }) => issueKey(prefix, number));
      return `“${key}” is no open follow-up of this deal. ${
        keys.length > 0 ? `These are: ${listOf(keys)}.` : "It has none."
      }`;
    }
    if (then !== "leave" && (then === "cancel") !== (to === "lost")) {
      return to === "lost"
        ? "The follow-ups of a lost deal are canceled or left."
        : "The follow-ups of a won deal are done, moved to the project or left.";
    }
    if (then !== "leave") {
      chosen.push({ number: issue.number, then });
    }
  }
  return chosen;
}

/** Who leads the new project. The owner of the deal, if the call says nothing and they are still here. */
async function leadOf(call: Call, { owner }: DealRow, given: string | null | undefined) {
  if (given === undefined) {
    return owner && (await call.records.members.find(owner.userId)) ? owner : null;
  }
  return given === null ? null : memberCalled(call, given);
}
/** The project that the call names, with what it leaves out taken from the deal. */
async function projectGiven(call: Call, row: DealRow, { project }: Given) {
  if (project === undefined || project === null) {
    const kept = project === undefined ? row.project : null;
    return {
      lead: null,
      wanted: kept ? { kind: "known", id: kept.id, withLinks: false } : { kind: "none" },
    };
  }
  const { withLinks = true, withDescription = true, target = null } = project;
  if (project.id !== undefined) {
    return { lead: null, wanted: { kind: "known", id: project.id.trim(), withLinks } };
  }
  const lead = await leadOf(call, row, project.lead);
  if (typeof lead === "string") {
    return lead;
  }
  return {
    lead,
    wanted: {
      kind: "new",
      id: randomUUID(),
      name: project.name ?? row.name,
      leadId: lead?.userId ?? null,
      targetOn: target,
      withDescription,
      withLinks,
    },
  };
}

const THEN = { done: "is done", move: "moves to the project", cancel: "is canceled" } as const;
/** All open follow-ups, also those that stay. */
const followUpFields = (
  open: ReadonlyArray<IssueSummary>,
  { followUps }: Winning | Losing,
  prefix: string,
): Array<Field> =>
  open.map(({ number, title }) => {
    const chosen = followUps.find((it) => it.number === number);
    return {
      name: issueKey(prefix, number),
      value: `${title}: ${chosen ? THEN[chosen.then] : "stays as it is"}`,
    };
  });

const runs = ({ startsOn, endsOn }: Pick<Winning, "startsOn" | "endsOn">) =>
  [startsOn && `from ${startsOn}`, endsOn && `until ${endsOn}`].filter(Boolean).join(" ");
/** With what it replaces, so that the card is another one when somebody changed that. */
const overwriting = (before: string | undefined, now: string) =>
  before && before !== now ? `${before} → ${now || "None"}` : now;

/** What the card says about the project of a won deal. */
async function projectFields(
  records: WorkspaceRecords,
  row: DealRow,
  { project }: Winning,
  lead: string | null,
): Promise<Array<Field>> {
  if (project.kind === "none") {
    return [{ name: "Project", value: overwriting(row.project?.name, "None") }];
  }
  const links = project.withLinks ? await records.deals.links(row.id) : [];
  const along =
    links.length > 0
      ? [{ name: "Pages and links", value: listOf(links.map(({ title }) => title)) }]
      : [];
  if (project.kind === "known") {
    const known = await records.projects.find(project.id);
    const name = known?.name ?? "";
    const gets = known?.company ? "" : `, which gets the customer ${row.company.name}`;
    const value = `${overwriting(row.project?.name, name)}${gets}`;
    return [{ name: "Project", value }, ...along];
  }
  const isDescribed = project.withDescription && row.description !== "";
  return [
    { name: "Project", value: overwriting(row.project?.name, `New: ${project.name}`) },
    { name: "Lead", value: lead ?? noLead.project },
    ...(project.targetOn ? [{ name: "Target", value: project.targetOn }] : []),
    {
      name: "Home page",
      value: isDescribed
        ? "A new page that begins with the description of the deal"
        : "A new page that everyone can read",
    },
    ...along,
  ];
}

/** What closes or reopens the deal, and what the agent then hears of it and of the project it won. */
const saving =
  (call: Call, { id, name }: DealRow, data: CloseDealInput, said: string) =>
  async () => {
    const { records } = call;
    await setClosed(records, signerOf(call), id, data);
    const project = data.to === "won" ? (await records.deals.find(id))?.project : null;
    return saved({
      text: `${said}${project ? ` Its project is “${project.name}” with the ID ${project.id}.` : ""}`,
      customer: { kind: "deal", id, name },
    });
  };

async function reopening(call: Call, row: DealRow): Promise<Approvable> {
  const isOwned =
    row.owner !== null && (await call.records.members.find(row.owner.userId)) !== null;
  return {
    title: `Reopen the deal “${row.name}”`,
    content: {
      kind: "fields",
      fields: [
        { name: "Customer", value: row.company.name },
        { name: "Stage", value: row.stage.name },
        { name: "Owner", value: isOwned && row.owner ? row.owner.name : NO_OWNER },
        ...(row.project ? [{ name: "Project", value: `${row.project.name} stays` }] : []),
      ],
    },
    run: saving(
      call,
      row,
      { to: "open", id: randomUUID() },
      `Reopened the deal “${row.name}” in ${row.stage.name}.`,
    ),
  };
}

async function losing(
  call: Call,
  row: DealRow,
  data: Losing,
  followUps: Array<Field>,
): Promise<Approvable> {
  const currency = await call.records.workspaces.currency();
  const reason = lostReasonName[data.reason];
  return {
    title: `Mark the deal “${row.name}” as lost`,
    content: {
      kind: "fields",
      fields: [
        { name: "Customer", value: row.company.name },
        { name: "Result", value: `Lost on ${data.on}` },
        { name: "Reason", value: reason },
        ...(data.note ? [{ name: "Note", value: data.note }] : []),
        { name: "Value", value: formatValue(row, currency) },
        ...followUps,
      ],
    },
    run: saving(call, row, data, `Marked the deal “${row.name}” as lost: ${reason}.`),
  };
}

async function winning(
  call: Call,
  row: DealRow,
  data: Winning,
  followUps: Array<Field>,
  lead: { userId: string; name: string } | null,
): Promise<Approvable> {
  const { records } = call;
  const currency = await records.workspaces.currency();
  const time = overwriting(runs(row), runs(data));
  const project = await projectFields(records, row, data, lead?.name ?? null);
  const { customerFrom } = data;
  return {
    title: `Mark the deal “${row.name}” as won`,
    content: {
      kind: "fields",
      fields: [
        { name: "Customer", value: row.company.name },
        { name: "Result", value: `Won on ${data.on}` },
        {
          name: "Value",
          value: overwriting(formatValue(row, currency), formatValue(data, currency)),
        },
        ...(time === "" ? [] : [{ name: "Runs", value: time }]),
        ...project,
        ...followUps,
        ...(customerFrom
          ? [
              {
                name: "Relationship",
                value: `${relationshipName[customerFrom]} → ${relationshipName.customer}`,
              },
            ]
          : []),
      ],
    },
    // A new project has another ID each time.
    plan: {
      ids: idsIn([
        row.company,
        data.saw,
        data.project.kind === "new" ? data.project.leadId : data.project,
      ]),
    },
    run: saving(call, row, data, `Marked the deal “${row.name}” as won.`),
  };
}

/** What the company was until now, if it becomes a customer with this deal. */
async function relationshipBefore(
  { companies }: WorkspaceRecords,
  row: DealRow,
  { makeCustomer }: Given,
) {
  const now = (await companies.find(row.company.id))?.relationship;
  if (now === undefined || now === "customer") {
    return null;
  }
  return (makeCustomer ?? (now === "prospect" || now === "former_customer")) ? now : null;
}

/** Why the deal cannot end like this. */
async function whyNotClosed(
  records: WorkspaceRecords,
  row: DealRow,
  data: Winning | Losing,
  projectId: string | undefined,
): Promise<string | null> {
  try {
    await checkClosing(records, row, data);
    return null;
  } catch (error) {
    if (!isProblem(error)) {
      throw error;
    }
    if (error.clash) {
      return describeDealClash(error.clash);
    }
    return data.on > (await todayAt(records))
      ? "The day cannot be one to come."
      : noProjectCalled(projectId ?? "");
  }
}

/** What a won deal brings and when. What the call leaves out stays as the deal has it. */
async function winningOf(
  records: WorkspaceRecords,
  row: DealRow,
  given: Given,
  { on, project }: { on: string; project: object },
) {
  return {
    once: given.once === undefined ? row.once : hundredths(given.once),
    monthly: given.monthly === undefined ? row.monthly : hundredths(given.monthly),
    startsOn: given.startsOn === undefined ? (row.startsOn ?? on) : given.startsOn,
    endsOn: given.endsOn === undefined ? row.endsOn : given.endsOn,
    project,
    customerFrom: await relationshipBefore(records, row, given),
    saw: sawOf(row),
  };
}

async function planClosing(call: Call, given: Given): Promise<Approvable | string> {
  const { records } = call;
  const row = await dealWith(records, given.id);
  if (typeof row === "string") {
    return refused(row);
  }
  if (row.state === given.to) {
    return `“${row.name}” is ${row.state} already. Nothing was changed.`;
  }
  if (row.state !== "open" && given.to !== "open") {
    return refused(`“${row.name}” is ${row.state}. Reopen it first.`);
  }
  if (given.to === "open") {
    return reopening(call, row);
  }
  if (!isAmount(given.once) || !isAmount(given.monthly)) {
    return refused(NO_CENTS);
  }
  const prefix = await records.workspaces.prefix();
  const open = followUpsIn(await allIssues(records)).get(row.id) ?? [];
  const followUps = chosenFollowUps(given, open, prefix);
  if (typeof followUps === "string") {
    return refused(followUps);
  }
  const project = await projectGiven(call, row, given);
  if (typeof project === "string") {
    return refused(project);
  }
  const on = given.on ?? (await todayAt(records));
  const { data, error } = closeDealInput.safeParse({
    to: given.to,
    id: randomUUID(),
    on,
    followUps,
    ...(given.to === "won"
      ? await winningOf(records, row, given, { on, project: project.wanted })
      : { reason: given.reason, note: given.note ?? null }),
  });
  if (error || data.to === "open") {
    return refused(error ? problemsIn(error) : "");
  }
  const why = await whyNotClosed(records, row, data, given.project?.id);
  if (why !== null) {
    return refused(why);
  }
  const fields = followUpFields(open, data, prefix);
  return data.to === "lost"
    ? losing(call, row, data, fields)
    : winning(call, row, data, fields, project.lead);
}

export const closeDeal = writes({
  setting: {
    title: "Win, lose and reopen deals",
    about: "Closes a deal with its project and follow-ups, or opens it again.",
  },
  description:
    "Marks a deal as won or lost, or opens it again, under your name. Read it with read_deal first. All of it is saved together or not at all. on is the day of the answer, and today unless you say otherwise. For won, once and monthly are amounts in the currency of the workspace, startsOn and endsOn the days from which and until which it runs, and what you leave out stays as it is on the deal. project makes a new project with name, lead, which is the name of a member, and target, a day, or takes one that exists by its id. It is for the same customer, its home page begins with the description of the deal, and the pages and links of the deal go along, unless withDescription or withLinks is false. Never make the project with create_project. The answer has its ID, so that you can add issues to it with create_issue afterwards. Without project there is none. followUps say what happens to the open follow-ups, by key: for won done or move, which puts them into the project, and for lost cancel. Those that you do not name stay as they are. So think about each: what the answer made unnecessary is done, and work that is still to do moves. makeCustomer false keeps a prospect a prospect. For lost, reason is price, timing, competitor, no_need, no_answer or other, and note says more in one line. open brings back a won or lost deal in the stage it had, and a project that was made stays. Write down what the customer said with log_activity.",
  input,
  // Of two that win at once, the second one finds it won.
  exclusive: () => true,
  ...prepared(planClosing),
});
