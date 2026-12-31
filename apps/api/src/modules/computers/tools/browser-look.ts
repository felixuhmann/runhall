import { z } from "zod";
import { outside } from "../../tools/tool.ts";
import { onScreen, takePicture } from "../browser.service.ts";
import { fieldsOf } from "../browser.text.ts";

export const browserLook = outside({
  offered: onScreen,
  setting: { title: "Look at websites", about: "Takes a picture of this thread’s page." },
  description: "Returns a picture of this thread's page, for what is drawn rather than written.",
  input: z.object({}),
  repeats: true,
  card: async () => ({
    title: "Look at this thread’s page",
    content: fieldsOf({ Picture: "The visible part of the page" }),
  }),
  run: (context) => takePicture(context, null),
});
