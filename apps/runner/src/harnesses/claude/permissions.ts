import { resolve } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { CanUseTool, HookCallback, Options } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { Processes } from "../../system/processes.ts";
import type { Ending } from "../ending.ts";
import type { HarnessTurn } from "../harness.ts";
import { stateOf } from "../workspace.ts";
import type { Reading } from "./reader.ts";
import { TOOL_PREFIX } from "./tools.ts";

const changed = z.object({
  file_path: z.string().optional(),
  notebook_path: z.string().optional(),
});
/** The state of the file that a call changes. Null for a call that names none. */
async function stampOf(input: object, folder: string): Promise<string | null> {
  const { file_path: file, notebook_path: notebook } = changed.parse(input);
  const path = file ?? notebook;
  return path === undefined ? null : stateOf(resolve(folder, path));
}

const CHANGES = new Set(["Edit", "Write", "NotebookEdit"]);

/** What Claude Code asks before and after its own calls. `folder` is that of the thread. */
export function permissionsFor(
  io: HarnessTurn,
  {
    turn,
    folder,
    processes,
    ending,
    hasProblem,
  }: {
    turn: Reading;
    folder: string;
    processes: Processes;
    ending: Ending;
    /** Whether the turn ends once its calls have. */
    hasProblem: () => boolean;
  },
): Pick<Options, "canUseTool" | "hooks"> {
  /** Where each call runs. A command can move those after it into another folder. */
  const folders = new Map<string, string>();

  const canUseTool: CanUseTool = async (tool, input, { toolUseID: callId, agentID }) => {
    // Runhall asks about these itself.
    if (tool.startsWith(TOOL_PREFIX)) {
      return { behavior: "allow" };
    }
    const no = (message: string) => {
      turn.refuse(callId);
      return { behavior: "deny" as const, message };
    };
    const place = folders.get(callId);
    if (agentID || place === undefined || !(await turn.known(callId))) {
      return no("This cannot run here.");
    }
    const stamp = () => (CHANGES.has(tool) ? stampOf(input, place) : Promise.resolve(null));
    const { isAllowed, message } = await ending.unlessOver(
      io.mayRun({ callId, input, folder: place, isElsewhere: place !== folder, stamp }),
    );
    if (!isAllowed) {
      return no(message);
    }
    if (ending.isOver()) {
      return Promise.withResolvers<never>().promise;
    }
    void processes.follow(() => turn.isDone(callId) || ending.isOver());
    return { behavior: "allow" };
  };
  const place: HookCallback = (input) => {
    if (input.hook_event_name === "PreToolUse") {
      folders.set(input.tool_use_id, input.cwd);
    }
    return Promise.resolve({});
  };
  /** Comes once all calls of an answer are over, right before Claude would ask its model again. */
  const goOn: HookCallback = async () => {
    // What came before this is read by then.
    await nextTurn();
    return hasProblem() || ending.isOver() || io.closing.aborted ? { continue: false } : {};
  };

  return {
    canUseTool,
    hooks: { PreToolUse: [{ hooks: [place] }], PostToolBatch: [{ hooks: [goOn] }] },
  };
}
