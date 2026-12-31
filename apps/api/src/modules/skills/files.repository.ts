import type { Transaction } from "@company/db";
import { isScript } from "./files.rules.ts";
import type { FileFacts } from "./loaded-skill.text.ts";

export interface NewFile {
  path: string;
  bytes: Uint8Array;
  isExecutable: boolean;
}

/** The files of the versions of skills. */
export function skillFileRecords(tx: Transaction, workspaceId: string) {
  return {
    /** One statement for each, because all files together can be too much for one. */
    add: async (skillId: string, number: number, files: Array<NewFile>) => {
      for (const { path, bytes, isExecutable } of files) {
        await tx.skillFile.createMany({
          data: {
            workspaceId,
            skillId,
            number,
            path,
            bytes: Uint8Array.from(bytes),
            executable: isExecutable,
          },
        });
      }
    },

    /** What a list of files says, without reading them whole. */
    list: async (
      skillId: string,
      number: number,
    ): Promise<Array<FileFacts & { isExecutable: boolean }>> => {
      const rows = await tx.$queryRaw<
        Array<{ path: string; size: number; isExecutable: boolean; start: Uint8Array }>
      >`
      SELECT "path", octet_length("bytes") AS "size", "executable" AS "isExecutable", substring("bytes" FROM 1 FOR 2) AS "start"
      FROM "skill_file"
      WHERE "workspace_id" = ${workspaceId}::uuid AND "skill_id" = ${skillId}::uuid AND "number" = ${number}::int
      ORDER BY "path" COLLATE "C"`;
      return rows.map(({ start, ...row }) => ({
        ...row,
        isScript: isScript(row.path, row.isExecutable ? 0o755 : 0o644, start),
      }));
    },

    find: async (skillId: string, number: number, path: string): Promise<Uint8Array | null> => {
      const found = await tx.skillFile.findUnique({
        where: { workspaceId_skillId_number_path: { workspaceId, skillId, number, path } },
        select: { bytes: true },
      });
      return found?.bytes ?? null;
    },

    /** All files with their bytes, for a copy, a zip or a comparison. */
    contents: async (skillId: string, number: number) => {
      const rows = await tx.skillFile.findMany({
        where: { workspaceId, skillId, number },
        select: { path: true, bytes: true, executable: true },
        orderBy: { path: "asc" },
      });
      return rows.map(({ path, bytes, executable }) => ({ path, bytes, isExecutable: executable }));
    },
  };
}
