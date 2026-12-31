import { z } from "zod";
import { pluginName, namedAgent } from "../names.ts";
import { id } from "../primitives.ts";
import { gitHubPlace } from "./audience.ts";

/** Where the newest version of a plugin was added from, and where the next one is looked for. */
export const pluginSource = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("uploaded") }),
  gitHubPlace.extend({ kind: z.literal("github") }),
]);
/** A package that brought skills and MCP servers. Removing it takes them all away. */
export const plugin = pluginName.extend({
  /** Whether its skills are only the caller’s. */
  isMine: z.boolean(),
  /** The only agent that works with its skills and servers. */
  owner: namedAgent.nullable(),
  source: pluginSource,
  skills: z.array(pluginName.extend({ isArchived: z.boolean(), forAll: z.boolean() })),
  servers: z.array(pluginName),
  /**
   * Its owner, or else those the caller can see that use a tool of its servers or have one of its
   * skills switched on.
   */
  agents: z.array(namedAgent),
});

/** What someone loses with a plugin, as the question named it: skills in use and servers. */
export const removePluginInput = z.object({ parts: z.array(id) });

export type RemovePluginInput = z.infer<typeof removePluginInput>;
export type Plugin = z.infer<typeof plugin>;
export type PluginSource = z.infer<typeof pluginSource>;
