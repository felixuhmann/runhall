import { randomUUID } from "node:crypto";
import type { Prisma, Transaction } from "@company/db";
import { storedPluginSource } from "../domain/skill-source.ts";
import type { StoredPluginSource } from "../domain/skill-source.ts";
import type { Owner } from "./skill-records.ts";

const pluginFields = {
  id: true,
  userId: true,
  agentId: true,
  name: true,
  source: true,
  skills: {
    select: { id: true, name: true, archivedAt: true, forAll: true },
    orderBy: { name: "asc" },
  },
  servers: { select: { id: true, name: true }, orderBy: { name: "asc" } },
} satisfies Prisma.PluginSelect;

const read = <Row extends { source: unknown }>({ source, ...row }: Row) => ({
  ...row,
  source: storedPluginSource.parse(source),
});

/**
 * The plugins for everyone, of the acting person and of agents they can use or edit. Changing one
 * needs the workspace lock.
 */
export function pluginRecords(tx: Transaction, workspaceId: string) {
  const key = (id: string) => ({ workspaceId_id: { workspaceId, id } });
  return {
    all: async () =>
      (
        await tx.plugin.findMany({
          where: { workspaceId },
          select: pluginFields,
          orderBy: [{ name: "asc" }, { id: "asc" }],
        })
      ).map(read),

    find: async (id: string) => {
      const row = await tx.plugin.findUnique({ where: key(id), select: pluginFields });
      return row && read(row);
    },

    /** Adds the plugin of this name, or notes that its newest version comes from `source`. */
    save: async ({ userId, agentId }: Owner, name: string, source: StoredPluginSource) => {
      const known = await tx.plugin.findFirst({
        where: { workspaceId, userId, agentId, name },
        select: { id: true },
      });
      const id = known?.id ?? randomUUID();
      await (known
        ? tx.plugin.updateMany({ where: { workspaceId, id }, data: { source } })
        : tx.plugin.createMany({ data: { workspaceId, id, userId, agentId, name, source } }));
      return { id, name };
    },

    remove: (id: string) => tx.plugin.deleteMany({ where: { workspaceId, id } }),

    /** A plugin goes with its last part. */
    removeEmpty: () =>
      tx.plugin.deleteMany({
        where: { workspaceId, skills: { none: {} }, servers: { none: {} } },
      }),
  };
}
