import { screenAction } from "@company/computer";
import { z } from "zod";
import { outside } from "../../tools/tool.ts";
import { onScreen, takePicture } from "../browser.service.ts";
import { fieldsOf } from "../browser.text.ts";

export const screenLook = outside({
  offered: onScreen,
  setting: { title: "Look at the desktop", about: "Takes a picture of the shared desktop." },
  description:
    "Returns a picture of the whole 1280 by 800 desktop or an area at double size. Coordinates always refer to the whole desktop.",
  input: z.object({ area: screenAction.options[0].shape.area.default(null) }),
  repeats: true,
  card: async (_, { area }) => ({
    title: "Look at the desktop",
    content: fieldsOf({
      Area: area
        ? area.width + " × " + area.height + " at " + area.x + ", " + area.y
        : "The whole desktop",
    }),
  }),
  run: (context, { area }) => takePicture(context, { action: "look", area }),
});
