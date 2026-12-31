import { z } from "zod";
import { attachFile as attach } from "../../files/computer-files.service.ts";
import { fileIdOf } from "../../files/files.rules.ts";
import { outside } from "../../tools/tool.ts";
import { filePath } from "../computers.schemas.ts";
import { onComputer, placeIn } from "../host.service.ts";
import { fileReceipt, fileRefusal } from "../receipts.text.ts";

export const attachFile = outside({
  offered: onComputer,
  setting: {
    title: "Attach files",
    about: "Puts files from its computer below its answer.",
  },
  description:
    "Attaches a file from your computer to your answer, up to 25 MB. A path starts in this thread's folder, like a command. Say in your answer what it is.",
  input: z.object({ path: filePath }),
  repeats: true,
  card: async (_, { path }) => ({
    title: "Attach a file",
    content: { kind: "fields", fields: [{ name: "File on its computer", value: path }] },
  }),
  run: async (context, { path }) => {
    const { host, thread } = placeIn(context);
    if (!(await context.markSent({ path }))) {
      return null;
    }
    const id = fileIdOf(context);
    const attached = await attach(host, thread, { id, path }, context.signal);
    return "file" in attached
      ? { output: fileReceipt(attached.file), isDone: true }
      : { output: fileRefusal(path, attached.refused), isDone: false };
  },
});
