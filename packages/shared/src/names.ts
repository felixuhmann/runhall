import { z } from "zod";
import { id, instant } from "./primitives.ts";

/** `face` is the emoji of an agent, and null for a person. */
export const author = z.object({ name: z.string(), face: z.string().nullable() });
/** Who saved something, and when. */
export const lastEdit = z.object({ by: author, at: instant });
/** Whoever is responsible for something. */
export const workPerson = z.object({ userId: id, name: z.string() });
/** `thread` is where an agent did it. Null for a person, and unless the caller can open it. */
export const activityLine = lastEdit.extend({
  thread: z.object({ agentId: id, conversationId: id }).nullable(),
});

/** An objective is a goal that projects serve. */
export const projectKind = z.enum(["project", "objective"]);
export type ProjectKind = z.infer<typeof projectKind>;
export const projectName = z.object({ id, name: z.string() });
export type ProjectName = z.infer<typeof projectName>;
/** Names either of the two. */
export const projectRef = projectName.extend({ kind: projectKind });
export type ProjectRef = z.infer<typeof projectRef>;

/** Whom the team sells to, and whoever works there. */
export const customerKind = z.enum(["company", "contact"]);
export type CustomerKind = z.infer<typeof customerKind>;
export const customerName = z.object({ id, name: z.string() });
export type CustomerName = z.infer<typeof customerName>;
/** Names either of the two. */
export const customerRef = customerName.extend({ kind: customerKind });
export const salesKind = z.enum([...customerKind.options, "deal"]);
export type SalesKind = z.infer<typeof salesKind>;
export const salesRef = customerName.extend({ kind: salesKind });
export type SalesRef = z.infer<typeof salesRef>;
/** What people write about and agents work on. A contact has none of its own. */
const aboutKind = salesKind.exclude(["contact"]);
export const aboutSales = customerName.extend({ kind: aboutKind });
export type AboutSales = z.infer<typeof aboutSales>;

/** The words around a hit, in segments. */
export const snippet = z.array(z.object({ text: z.string(), hit: z.boolean() }));

/**
 * Without a model, the thread starts on the agent's. Everyone who can use the agent sees and writes
 * in a `shared` thread, which only a public agent has.
 */
export const mention = z.object({ kind: z.enum(["person", "agent"]), id });
export type Mention = z.infer<typeof mention>;

/** As it was when an agent saw or saved it. */
export const issueName = z.object({ number: z.int(), key: z.string(), title: z.string() });

export type PageEdit = z.infer<typeof activityLine>;

export const label = z.object({ id, name: z.string() });
export type Label = z.infer<typeof label>;

export const namedAgent = z.object({ id, name: z.string(), face: z.string() });
export type NamedAgent = z.infer<typeof namedAgent>;

export const pluginName = z.object({ id, name: z.string() });
