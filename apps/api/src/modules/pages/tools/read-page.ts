import { z } from "zod";
import { isProblem } from "../../../platform/problem.ts";
import { partOf } from "../../tools/results.text.ts";
import { reads } from "../../tools/tool.ts";
import { NOT_FOUND } from "../../tools/wording.text.ts";
import { readPageTool } from "../pages.schemas.ts";
import { readPageWithRelations } from "../pages.service.ts";

/** Reads with the same access as `search_pages`. */
export const readPage = reads({
  setting: { title: "Read pages", about: "Opens the pages it has access to." },
  description:
    "Returns the text of a page, who can open it, the parent page it stands below, the related pages its text links to and the projects, companies and deals that link to it. A long page comes in parts. A link to another page looks like [Title](page:ID), or <page:ID> without its title.",
  input: readPageTool.input,
  run: async (
    { runtime, reader, job: { workspaceId } },
    { pageId, from },
  ): Promise<z.output<typeof readPageTool.output> | string> => {
    if (!z.uuid().safeParse(pageId).success) {
      return NOT_FOUND;
    }
    try {
      const page = await readPageWithRelations(runtime, reader, { workspaceId, pageId });
      const { id, title, lastEdit, parent, related, projects, companies, deals, readers, body } =
        page;
      return {
        id,
        title,
        lastEdit,
        parent,
        related,
        projects,
        companies,
        deals,
        readers,
        ...partOf(body, from),
      };
    } catch (error) {
      if (isProblem(error)) {
        return NOT_FOUND;
      }
      throw error;
    }
  },
});
