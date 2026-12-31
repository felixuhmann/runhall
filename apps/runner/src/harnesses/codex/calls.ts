import { z } from "zod";
import type { Heard } from "./app-server.ts";
import { idOf, takeOurs } from "./call.ts";
import type { Around, Call } from "./call.ts";
import { commandAsks } from "./items.ts";
import type { Item } from "./items.ts";
import { takeOwn } from "./own-call.ts";

const asking = z.object({ itemId: z.string().optional(), callId: z.string().optional() });

/** Whether this is the question that someone answers. They allow a call once, not what it asks later. */
function isFirst(call: Call | undefined, { method, params }: Heard): call is Call {
  const command =
    method === "item/commandExecution/requestApproval" ? commandAsks.parse(params) : null;
  return (
    call !== undefined &&
    !call.hasAsked &&
    !command?.approvalId &&
    !command?.networkApprovalContext &&
    (command?.kind ?? "command") === "command" &&
    /^item\/(?:tool\/call|\w+\/requestApproval)$/u.test(method)
  );
}

/** The calls of one turn. Takes them one after the other, as Codex began them. */
export function openCalls(around: Around, fail: (error: unknown) => void) {
  const calls = new Map<string, Call>();
  let line = Promise.resolve();

  /** The call of this item, which begins with it. */
  const callOf = (its: Item): Call => {
    const known = calls.get(its.id);
    if (known) {
      return known;
    }
    const call: Call = {
      its,
      words: around.transcript.beginCall(),
      asks: Promise.withResolvers(),
      hasAsked: false,
      end: Promise.withResolvers(),
    };
    calls.set(its.id, call);
    line = line.then(() =>
      its.type === "dynamicToolCall" ? takeOurs(call, around) : takeOwn(call, around),
    );
    line.catch(fail);
    return call;
  };

  return {
    begin: (its: Item) => {
      callOf(its);
    },
    end: (its: Item) => {
      callOf(its).end.resolve(its);
    },
    /** Codex says more about a call that has begun. */
    change: (id: string, change: (its: Item) => Item | undefined) => {
      const call = calls.get(id);
      if (call) {
        call.its = change(call.its) ?? call.its;
      }
    },
    /** Codex asks something about a call, or something else. */
    ask: (heard: Heard) => {
      const { itemId = "", callId = itemId } = asking.parse(heard.params);
      const call = calls.get(callId);
      if (isFirst(call, heard)) {
        call.hasAsked = true;
        call.asks.resolve(heard);
        return;
      }
      const isApproval = call && heard.method.endsWith("/requestApproval");
      around.checkSignIn().then(() => {
        if (isApproval) {
          around.server.reply(idOf(heard), { decision: "decline" });
        } else {
          around.server.refuse(idOf(heard));
        }
      }, fail);
    },
    /** Codex is done. What still runs has no end. */
    finish: () => {
      for (const { end } of calls.values()) {
        end.resolve(null);
      }
    },
    /** Once all calls until now are through. Rejects when one of them could not be. */
    through: () => line,
    /** Once no call is left, also none that began meanwhile. */
    idle: async () => {
      let last;
      while (last !== line) {
        last = line;
        await last.catch(() => undefined);
      }
    },
  };
}
export type Calls = ReturnType<typeof openCalls>;
