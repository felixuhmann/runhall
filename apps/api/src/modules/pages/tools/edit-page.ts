import { z } from "zod";
import { refused } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import {
  editPage as editAsAgent,
  outcomeOf,
  plannedEdit,
  savePlannedEdit,
  writerOf,
} from "../agent-pages.service.ts";
import { readerNamesOf } from "../pages.service.ts";

export const editPage = writes({
  setting: { title: "Change pages", about: "Changes passages of pages it has access to." },
  description:
    "Changes passages of a page. old is copied exactly from read_page and must occur once, so take a longer passage if it occurs more often. An empty old adds new as a line at the end, and an empty new removes old. All edits of one call are saved together or not at all. If the page changed and a passage is gone, nothing is saved: read it again. Nothing from your note about a person goes on a page.",
  input: z.object({
    pageId: z.uuid(),
    edits: z.array(z.object({ old: z.string(), new: z.string() })).min(1),
  }),
  card: async (call, input) => {
    const { records } = call;
    const plan = await plannedEdit(records, input);
    if (plan.refusal !== undefined) {
      return refused(plan.refusal);
    }
    const { row, readers } = plan;
    const { id, title } = row;
    return {
      title: `Change the page “${title}”`,
      content: {
        kind: "edits",
        page: { id, title },
        edits: input.edits,
        readers: readerNamesOf(row),
      },
      plan: { readers },
      run: async () => outcomeOf(await savePlannedEdit(records, writerOf(call), plan)),
    };
  },
  run: async (call, input) => outcomeOf(await editAsAgent(call.records, writerOf(call), input)),
});
