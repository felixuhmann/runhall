import { changeStart, eventStart, issueStatus, routineEvent, when as start } from "@company/shared";
import type { EventStart, When } from "@company/shared";
import { z } from "zod";
import { noneCalled } from "../tools/wording.text.ts";
import { peopleCalled } from "../workspaces/people-by-name.rules.ts";

const name = z.string().trim().min(1).optional();
/** A start by an event as an agent gives it, with names instead of IDs. */
const calledStart = z.strictObject({
  on: z.literal("event"),
  event: routineEvent,
  only: z
    .strictObject({
      stage: name,
      label: name,
      owner: name,
      status: issueStatus.optional(),
      project: name,
      assignee: name,
      about: z.enum(["issue", "deal", "company"]).optional(),
    })
    .optional(),
});
type CalledStart = z.output<typeof calledStart>;
/** Coding tools on a computer show the tools of Runhall under this prefix. */
const ON_DEVICE = /^mcp__runhall__/u;
/** A start by something new as an agent gives it. Runhall knows how people call the tool. */
const calledChange = z.strictObject({
  on: z.literal("change"),
  tool: changeStart.shape.tool.transform((tool) => tool.replace(ON_DEVICE, "")),
  // A schema that names itself, as that of JSON does, is refused by some models.
  input: z.record(z.string(), z.unknown()).default({}).pipe(changeStart.shape.input),
  every: changeStart.shape.every,
});
/** Any start as an agent gives it. Without a time zone, it is that of the person. */
export const calledWhen = z.discriminatedUnion("on", [
  start.options[0].partial({ timeZone: true }),
  start.options[1].partial({ timeZone: true }),
  calledStart,
  calledChange,
]);
export type CalledWhen = z.output<typeof calledWhen>;

interface Named {
  id: string;
  name: string;
}
interface Known {
  stages: Array<Named>;
  labels: Array<Named>;
  projects: Array<Named>;
  people: Array<Named>;
  /** Whom the words “me” mean. Null where several people can write. */
  me: string | null;
}

const isCalled = (given: string) => (it: Named) =>
  it.name.toLowerCase() === given.toLowerCase() || it.id === given.toLowerCase();

function personCalled(given: string, { people, me }: Known): Array<Named> | string {
  if (given.toLowerCase() !== "me") {
    return peopleCalled(people, given);
  }
  return me === null
    ? "Several people can write in this thread, so “me” is nobody. Give a name."
    : people.filter(({ id }) => id === me);
}

/** The only one with this name, or why there is none. */
export function oneCalled(
  given: string,
  found: Array<Named> | string,
  kinds: Parameters<typeof noneCalled>[1],
  all: Array<Named>,
): Named | string {
  if (typeof found === "string") {
    return found;
  }
  const [first, another] = found;
  if (!first) {
    return noneCalled(
      given,
      kinds,
      all.map((it) => it.name),
    );
  }
  return another
    ? `Several ${kinds[1]} are called “${given}”. ${kinds[0] === "person" ? "Give the whole name." : "Give the ID instead."}`
    : { id: first.id, name: first.name };
}

/** The start with what its filter names, or why it cannot be that. */
export function startCalled({ event, only = {} }: CalledStart, known: Known): EventStart | string {
  const { stages, labels, projects, people } = known;
  const { stage, label, owner, project, assignee, status, about } = only;
  const named = {
    stage: stage && oneCalled(stage, stages.filter(isCalled(stage)), ["stage", "stages"], stages),
    label: label && oneCalled(label, labels.filter(isCalled(label)), ["label", "labels"], labels),
    project:
      project &&
      oneCalled(project, projects.filter(isCalled(project)), ["project", "projects"], projects),
    owner: owner && oneCalled(owner, personCalled(owner, known), ["person", "people"], people),
    assignee:
      assignee && oneCalled(assignee, personCalled(assignee, known), ["person", "people"], people),
  };
  const wrong = Object.values(named).find((it) => typeof it === "string");
  if (wrong !== undefined) {
    return wrong;
  }
  if (event === "comment_added" && project && about && about !== "issue") {
    return "Only an issue is in a project, so project goes with about issue alone.";
  }
  const given = Object.entries({ ...named, status, about }).filter(([, it]) => it !== undefined);
  const { data, error } = eventStart.safeParse({
    on: "event",
    event,
    only: Object.fromEntries(given),
  });
  if (data) {
    return data;
  }
  const extra = error.issues
    // The last form of a filter with several has the most keys.
    .flatMap((issue) => (issue.code === "invalid_union" ? (issue.errors.at(-1) ?? []) : [issue]))
    .flatMap((issue) => (issue.code === "unrecognized_keys" ? issue.keys : []));
  return `${event} cannot be filtered by ${extra.join(" or ")}.`;
}

/** The same start as an agent gives it. */
export function asCalled(when: When) {
  if (when.on === "change") {
    const { name: _, ...start } = when;
    return start;
  }
  return when.on === "event"
    ? {
        ...when,
        only: Object.fromEntries(
          Object.entries<string | { name: string | null } | undefined>(when.only).map(
            ([key, it]) => [key, typeof it === "object" ? (it.name ?? "(deleted)") : it],
          ),
        ),
      }
    : when;
}
