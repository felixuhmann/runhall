import { MAC } from "@company/shared";
import type { MacCall, TurnPart, TurnResult } from "@company/shared";
import type { HarnessTurn, Question, Step } from "../harnesses/harness.ts";
import { shaOf } from "../masking/masker.ts";
import type { Masker } from "../masking/masker.ts";

type Part<Kind extends TurnPart["kind"]> = Omit<Extract<TurnPart, { kind: Kind }>, "kind">;

/** The way of a turn to Runhall and back. All that goes over it is masked already. */
export interface TurnLine extends Pick<HarnessTurn, "result" | "usage" | "closing" | "signal"> {
  draft: (text: string) => void;
  step: (step: Part<"step">) => void;
  /** Rejects when the turn is over. */
  ask: (asks: Part<"asks">) => Promise<Extract<TurnResult, { isAllowed: boolean }>>;
  did: (did: Part<"did">) => void;
  refused: (refusal: Pick<Part<"refused">, "reason" | "resetsAt">) => void;
}

/** What goes with every turn on this computer. */
export interface TurnHost {
  masker: Masker;
  platform: MacCall["platform"];
}

/** The file is not what the card was about any more. */
const CHANGED_NOW = "The file changed at this moment. Nothing was done.";

/** The turn as its harness sees it. Masks, cuts and checks what goes over the line. */
export function harnessTurn(line: TurnLine, { masker, platform }: TurnHost): HarnessTurn {
  let isRefused = false;

  const shownCall = ({ callId, of, tool, input }: Step["calls"][number]) =>
    of === "runhall"
      ? { callId, tool, input: masker.input(input) }
      : { callId, tool: MAC, input: JSON.stringify(masker.call(tool, input, platform)) };

  async function mayRun({ callId, input, folder, isElsewhere, stamp }: Question) {
    const before = await stamp();
    const { isAllowed, message } = await line.ask({
      callId,
      sha: shaOf(input, folder),
      stamp: before,
      folder: isElsewhere ? masker.here(folder) : null,
    });
    if (isAllowed && (await stamp()) !== before) {
      line.did({ callId, status: "not_run", text: CHANGED_NOW });
      return { isAllowed: false, message: CHANGED_NOW };
    }
    return { isAllowed, message };
  }

  return {
    begins: masker.learn,
    draft: (text) => {
      line.draft(masker.draft(text));
    },
    step: ({ text, calls, ...rest }) => {
      line.step({ text: masker.text(text), calls: calls.map(shownCall), ...rest });
    },
    mayRun,
    did: ({ text, ...rest }) => {
      line.did({ ...rest, text: masker.result(text) });
    },
    refused: ({ part }) => {
      if (part.kind === "refused" && !isRefused) {
        isRefused = true;
        line.refused({ reason: part.reason, resetsAt: part.resetsAt });
      }
    },
    result: line.result,
    usage: line.usage,
    closing: line.closing,
    signal: line.signal,
  };
}
