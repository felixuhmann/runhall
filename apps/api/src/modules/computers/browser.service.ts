import { page } from "@company/computer";
import type { PageAction, ScreenAction } from "@company/computer";
import { readUpTo, saveComputerFile } from "../files/computer-files.service.ts";
import { fileIdOf } from "../files/files.rules.ts";
import { refusal } from "../tools/plan.ts";
import type { Dispatch, Outcome, RunContext } from "../tools/tool.ts";
import { visitTitle } from "./browser.text.ts";
import { isNobody, refusalIn, sendTo } from "./computer.client.ts";
import { onComputer, placeIn, placeOf } from "./host.service.ts";
import { reach } from "./reach.service.ts";
import { whyOffText } from "./receipts.text.ts";
import { wake } from "./wake.service.ts";

/** Only reads may cross a broken connection twice. For input, wake and check the port
 * before writing sent. A broken connection from then on means the result is unknown. */
async function contactComputer(
  context: Dispatch,
  action: PageAction | ScreenAction | null,
  path: string,
  receive: (response: Response, home: Date) => Promise<Outcome>,
): Promise<Outcome | null> {
  const { host, thread } = placeIn(context);
  const place = placeOf(thread);
  const { signal, markSent } = context;
  const finish = async (answer: Response, home: Date) =>
    answer.ok ? receive(answer, home) : refusal(await refusalIn(answer));
  if (!action || action.action === "read" || action.action === "look") {
    if (!(await markSent(null))) {
      return null;
    }
    const reached = await reach(
      host,
      place,
      action ? { method: "POST", path, json: action } : { method: "GET", path },
      signal,
    );
    return "off" in reached
      ? refusal(whyOffText(reached.off))
      : finish(reached.answer, reached.computer.home);
  }
  const computer = await wake(host, place, signal);
  if ("problem" in computer) {
    return refusal(whyOffText(computer.problem));
  }
  if (!(await markSent({ computerId: computer.id }))) {
    return null;
  }
  if (path.startsWith("/runs/")) {
    context.mouse.computer = computer;
  }
  const answer = await sendTo(host, computer, "POST", path, { json: action, signal });
  if (isNobody(answer)) {
    await answer.body?.cancel();
    return refusal("The computer went to sleep. Nothing happened. Open the page again.");
  }
  return finish(answer, computer.home);
}

/** Does something on the page in the tab of this thread, and reads what is there then. */
export const visitPage = (context: Dispatch, action: PageAction) =>
  contactComputer(
    context,
    action,
    "/threads/" + context.job.conversationId + "/page",
    async (answer) => {
      const current = page.parse(await answer.json());
      const title = visitTitle(action.action, current.url);
      return { isDone: true, output: { ...current, shown: { kind: "browser", title } } };
    },
  );

/** For tools that show the model a picture. */
export const onScreen = (context: RunContext) => onComputer(context) && context.readsPictures;

/** Its tool is one of `PICTURE_TOOLS`. Without an action it shows the page, not the desktop. */
export function takePicture(context: Dispatch, action: ScreenAction | null) {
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
