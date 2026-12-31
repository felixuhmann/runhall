import { z } from "zod";
import { outside } from "../../tools/tool.ts";
import { visitPage } from "../browser.service.ts";
import { fieldsOf } from "../browser.text.ts";
import { onComputer } from "../host.service.ts";

export const browserRead = outside({
  offered: onComputer,
  setting: { title: "Read websites", about: "Reads the page in this thread’s tab." },
  description:
    "Reads this thread's page with element references. Use next as after to read on. References last until the page changes or the element disappears.",
  input: z.object({ after: z.int().nonnegative().default(0) }),
  repeats: true,
  card: async (_, { after }) => ({
    title: "Read this thread’s page",
    content: fieldsOf({ From: after === 0 ? "The beginning" : "Character " + after }),
  }),
  run: (context, { after }) => visitPage(context, { action: "read", after }),
});
