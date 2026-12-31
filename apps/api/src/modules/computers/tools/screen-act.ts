import { screenAction } from "@company/computer";
import { z } from "zod";
import { outside } from "../../tools/tool.ts";
import { onScreen, takePicture } from "../browser.service.ts";
import { fieldsOf } from "../browser.text.ts";

const input = z
  .object({
    action: z.enum(["click", "drag", "press", "type", "scroll"]),
    x: z.int().optional(),
    y: z.int().optional(),
    toX: z.int().optional(),
    toY: z.int().optional(),
    button: z.enum(["left", "right", "middle"]).default("left"),
    times: z.int().default(1),
    text: z.string().optional(),
    keys: z.string().optional(),
    direction: z.enum(["up", "down", "left", "right"]).optional(),
    steps: z.int().default(3),
  })
  .refine(
    (value) => screenAction.safeParse(value).success,
    "Give the coordinates or text for this action.",
  );

const titles = {
  click: "Click",
  drag: "Drag",
  scroll: "Scroll",
  press: "Press keys",
  type: "Type",
  look: "Look",
};

export const screenAct = outside({
  offered: onScreen,
  setting: {
    title: "Use the desktop",
    about: "Uses the keyboard and mouse on the shared desktop.",
  },
  description:
    "Acts on the desktop and returns a picture. Use whole-screen x,y for click, drag (toX,toY), scroll (direction and steps). Use text for type, keys for press, such as Return or ctrl+l.",
  input,
  card: async (_, given) => {
    const action = screenAction.parse(given);
    return {
      title: titles[action.action] + " on the desktop",
      content: fieldsOf(
        Object.fromEntries(
          Object.entries(action)
            .filter(([key]) => key !== "action")
            .map(([key, value]) => [key, String(value)]),
        ),
      ),
    };
  },
  run: (context, given) => takePicture(context, screenAction.parse(given)),
});
