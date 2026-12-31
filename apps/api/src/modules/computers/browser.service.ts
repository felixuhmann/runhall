import type { PageAction, ScreenAction } from "@company/computer";
import { refusal } from "../tools/plan.ts";
import type { Dispatch, Outcome } from "../tools/tool.ts";
import { reach, refusalIn } from "./commands.service.ts";
import { isNobody, sendTo } from "./computer.client.ts";
import { placeOf, wake } from "./host.service.ts";
import { whyOffText } from "./receipts.text.ts";
import { placeIn } from "./watched-commands.service.ts";

/** Only reads may cross a broken connection twice. For input, wake and check the port
 * before writing sent. A broken connection from then on means the result is unknown. */
export async function contactComputer(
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
