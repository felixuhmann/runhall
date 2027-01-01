import { randomUUID } from "node:crypto";
import {
  activityTarget,
  logActivityInput,
  loggedKind,
  loggedKindName,
  todayIn,
  uuid,
  withNames,
} from "@company/shared";
import type { ActivityTarget, LogActivityInput } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { customerWith } from "../../customers/by-name.service.ts";
import { contactsWith, dealWith } from "../../deals/by-name.service.ts";
import { textNaming } from "../../tools/people.ts";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { listOf, problemsIn } from "../../tools/wording.text.ts";
import { addActivity } from "../sales-activity.service.ts";
import { loggedWith } from "../sales-activity.text.ts";

const input = z.object({
  on: activityTarget.shape.kind,
  id: z.string(),
  kind: z.enum(["comment", ...loggedKind.options]),
  text: z.string(),
  replyTo: z.string().optional(),
  day: z.string().optional(),
  contacts: z.array(z.string()).optional(),
  messageId: z.string().optional(),
});
type Given = z.output<typeof input>;
type Comment = Extract<LogActivityInput, { kind: "comment" }>;
type Logged = Exclude<LogActivityInput, Comment>;

/** Why these do not go together, in words that say what to do. */
function whyNot({ kind, day, contacts, messageId, replyTo }: Given): string | null {
  if (kind === "comment") {
    return day !== undefined || contacts !== undefined || messageId !== undefined
      ? "A comment has no day, contacts or messageId. Use call, meeting or email for what took place."
      : null;
  }
  if (replyTo !== undefined) {
    return "Only a comment can answer one.";
  }
  if (messageId !== undefined && kind !== "email") {
    return "Only an email has a messageId.";
  }
  return day === undefined ? "Give the day on which it took place, such as 2027-01-05." : null;
}

/** The comment that the new one stands below, and the one it answers. Replies are one level deep. */
async function answerTo({ salesActivity }: WorkspaceRecords, about: ActivityTarget, given: string) {
  const comments = (await salesActivity.of(about)).filter(({ kind }) => kind === "comment");
  const { data: id } = uuid.safeParse(given.trim());
  const answered = comments.find((it) => it.id === id);
  const first = comments.find((it) => it.id === (answered?.parentId ?? id));
  return answered?.body && first?.body ? { answered, first } : null;
}

type Answer = NonNullable<Awaited<ReturnType<typeof answerTo>>>;

/** The input as it is saved, and what a card says about it. */
interface Written<Input> {
  data: Input;
  /** Such as “the deal “Shop””. */
  place: string;
  /** The text with the names of whom it mentions. */
  said: string;
  /** Such as “ and mentioned Ana”. */
  told: string;
  ids: Array<string>;
  save: (text: string) => Approvable["run"];
}

function commentCard(
  { place, said, told, ids, save }: Written<Comment>,
  answered: Answer["answered"] | undefined,
): Approvable {
  const nameOf = (id: string) => answered?.mentions.find((it) => it.id === id)?.name;
  return {
    title: `Comment on ${place}`,
    content: {
      kind: "fields",
      fields: [
        ...(answered?.body
          ? [{ name: `Answers ${answered.by.name}`, value: withNames(answered.body, nameOf) }]
          : []),
        { name: "Comment", value: said },
      ],
    },
    plan: { ids },
    run: save(`Commented on ${place}${told}.`),
  };
}

/** A call, meeting or email. It took place already, and nobody has logged the same email. */
async function planLogged(
  { workspaces, salesActivity, contacts }: WorkspaceRecords,
  { data, place, said, told, ids, save }: Written<Logged>,
): Promise<Approvable | string> {
  const { kind, day, contactIds } = data;
  if (day > todayIn(await workspaces.timeZone(), new Date())) {
    return refused(
      "This day is still to come. Log it once it took place, and make an issue for what is planned.",
    );
  }
  if (kind === "email" && data.messageId !== null) {
    const first = await salesActivity.withMessageId(data.messageId);
    if (first) {
      const { about: of, id } = first;
      return `This email is there already: ${id}, on the ${of.kind} “${of.name}” (${of.id}). Nothing was added.`;
    }
  }
  const names = await Promise.all(
    contactIds.map(async (id) => (await contacts.find(id))?.name ?? id),
  );
  const what = loggedWith(kind, names);
  const article = kind === "email" ? "an" : "a";
  return {
    title: `Log ${article} ${kind} on ${place}`,
    content: {
      kind: "fields",
      fields: [
        { name: "Day", value: day },
        ...(names.length > 0 ? [{ name: "Contacts", value: listOf(names) }] : []),
        { name: loggedKindName[kind], value: said },
      ],
    },
    plan: { ids },
    run: save(
      `Logged ${article} ${what.charAt(0).toLowerCase()}${what.slice(1)} of ${day} on ${place}${told}.`,
    ),
  };
}

async function planActivity(call: Call, given: Given): Promise<Approvable | string> {
  const { records } = call;
  const { on, kind } = given;
  const row = await (on === "deal"
    ? dealWith(records, given.id)
    : customerWith(records, "company", given.id));
  if (typeof row === "string") {
    return refused(row);
  }
  const why = whyNot(given);
  if (why) {
    return refused(why);
  }
  const contacts = await contactsWith(records, { contacts: given.contacts });
  if (typeof contacts === "string") {
    return refused(contacts);
  }
  const written = await textNaming(call, given.text);
  if (typeof written === "string") {
    return refused(written);
  }
  const about = { kind: on, id: row.id };
  const answer =
    given.replyTo === undefined ? undefined : await answerTo(records, about, given.replyTo);
  if (answer === null) {
    return refused(`The comment in replyTo is not there. Read the ${on} again.`);
  }
  const { data, error } = logActivityInput.safeParse({
    id: randomUUID(),
    about,
    kind,
    body: written.body,
    ...(kind === "comment"
      ? { parentId: answer?.first.id ?? null }
      : { day: given.day, contactIds: contacts.contactIds }),
    ...(kind === "email" && { messageId: given.messageId ?? null }),
  });
  if (error) {
    return refused(problemsIn(error));
  }
  const place = `the ${on} “${row.name}”`;
  const common = {
    place,
    said: withNames(data.body, written.nameOf),
    told: written.names.length > 0 ? ` and mentioned ${listOf(written.names)}` : "",
    // A customer can be another one of the same name after a merge.
    ids: [row.id, ...contacts.contactIds, ...written.ids],
    save: (text: string) => async () => {
      await addActivity(records, signerOf(call), data);
      return saved({ text, customer: { ...about, name: row.name } }, data.id);
    },
  };
  return data.kind === "comment"
    ? commentCard({ data, ...common }, answer?.answered)
    : planLogged(records, { data, ...common });
}

/** Everyone in a workspace can write about its companies and deals, and so can every agent. */
export const logActivity = writes({
  setting: {
    title: "Log activity",
    about: "Writes comments, calls, meetings and emails on deals and companies.",
  },
  description:
    "Writes a comment on a deal or a company, or writes down a call, meeting or email that took place, under your name. on and id say which one, with an ID from find_deals or find_customers. Take the deal that it is about, and the company if it is about none. text is Markdown and short: for a call, meeting or email, what was said and what comes next. @ before the name of a member, such as @Ana, puts it in that person's inbox. To answer a comment, give its id from read_deal or read_customer as replyTo. A call, meeting or email needs its day, such as 2027-01-05, not one to come, and contacts has the IDs of the contacts who took part. For an email also give messageId whenever the mail tool shows it. That is the header Message-ID, which is the same in every mailbox, not the ID that the mail tool itself uses. With it, an email that someone logged already is not added again. A message in a chat such as WhatsApp is an email or a comment. Everyone in the workspace and every agent can read it, also when you work in an Only me thread, so leave out what only the person you work for should know.",
  input,
  // Two agents can have the same email at the same moment, and nobody deletes what it is about.
  exclusive: () => true,
  ...prepared(planActivity),
});
