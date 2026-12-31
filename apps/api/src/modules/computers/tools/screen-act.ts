import { screenAction } from "@company/computer";
import type { ScreenAction } from "@company/computer";
import { z } from "zod";
import { readUpTo, saveComputerFile } from "../../files/files.service.ts";
import { outside } from "../../tools/tool.ts";
import type { Dispatch, RunContext } from "../../tools/tool.ts";
import { contactComputer } from "../browser.service.ts";
import { fileIdOf, onComputer, placeIn } from "../watched-commands.service.ts";
import { fields } from "./browser-act.ts";

const offered = (context: RunContext) => onComputer(context) && context.readsPictures;

function picture(context: Dispatch, action: ScreenAction | null) {
  const { host, thread } = placeIn(context);
  const path = action
    ? "/runs/" + context.job.runId + "/screen?thread=" + thread.conversationId
    : "/threads/" + thread.conversationId + "/picture";
  return contactComputer(context, action, path, async (answer, home) => {
    const content = await readUpTo(answer, 4 * 1024 * 1024);
    if (!content) {
      return { output: "The picture is larger than 4 MB. Look at a smaller area.", isDone: false };
    }
    const name = action ? "Desktop" : "Browser";
    const { file } = await saveComputerFile(host, thread, {
      id: fileIdOf(context),
      name: name + ".jpg",
      home,
      content,
    });
    return {
      output: {
        picture: file,
        text: name + " picture kept in this thread as " + file.name,
        shown: { kind: "picture", file },
      },
      isDone: true,
    };
  });
}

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

export const screenTools = {
  browser_look: outside({
    offered,
    setting: { title: "Look at websites", about: "Takes a picture of this thread’s page." },
    description: "Returns a picture of this thread's page, for what is drawn rather than written.",
    input: z.object({}),
    repeats: true,
    card: async () => ({
      title: "Look at this thread’s page",
      content: fields({ Picture: "The visible part of the page" }),
    }),
    run: (context) => picture(context, null),
  }),
  screen_look: outside({
    offered,
    setting: { title: "Look at the desktop", about: "Takes a picture of the shared desktop." },
    description:
      "Returns a picture of the whole 1280 by 800 desktop or an area at double size. Coordinates always refer to the whole desktop.",
    input: z.object({ area: screenAction.options[0].shape.area.default(null) }),
    repeats: true,
    card: async (_, { area }) => ({
      title: "Look at the desktop",
      content: fields({
        Area: area
          ? area.width + " × " + area.height + " at " + area.x + ", " + area.y
          : "The whole desktop",
      }),
    }),
    run: (context, { area }) => picture(context, { action: "look", area }),
  }),
  screen_act: outside({
    offered,
    setting: {
      title: "Use the desktop",
      about: "Uses the keyboard and mouse on the shared desktop.",
    },
    description:
      "Acts on the desktop and returns a picture. Use whole-screen x,y for click, drag (toX,toY), scroll (direction and steps). Use text for type, keys for press, such as Return or ctrl+l.",
    input,
    card: async (_, given) => {
      const action = screenAction.parse(given);
      const titles = {
        click: "Click",
        drag: "Drag",
        scroll: "Scroll",
        press: "Press keys",
        type: "Type",
        look: "Look",
      };
      return {
        title: titles[action.action] + " on the desktop",
        content: fields(
          Object.fromEntries(
            Object.entries(action)
              .filter(([key]) => key !== "action")
              .map(([key, value]) => [key, String(value)]),
          ),
        ),
      };
    },
    run: (context, given) => picture(context, screenAction.parse(given)),
  }),
};
