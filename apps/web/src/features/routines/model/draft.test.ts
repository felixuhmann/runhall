import { describe, expect, it } from "vite-plus/test";
import { noDraft, shownWith, withChange, writtenIn } from "./draft.ts";
import { newValues } from "./form.ts";
import type { RoutineValues } from "./form.ts";

const first = { ...newValues("Europe/Vienna"), name: "First", instruction: "Look." };
const write = (
  steps: Array<{ now?: Partial<RoutineValues>; change?: Partial<RoutineValues> }>,
): { shown: RoutineValues; written: Partial<RoutineValues> } => {
  let now = first;
  let revision = 1;
  let draft = noDraft(revision);
  for (const step of steps) {
    if (step.now) {
      now = Object.assign({}, now, step.now);
      revision += 1;
    }
    if (step.change) {
      draft = withChange({ now, revision }, draft, step.change);
    }
  }
  return { shown: shownWith(now, draft), written: writtenIn(now, draft) };
};

describe("what someone writes over a routine that others change too", () => {
  it("is not theirs once they changed it back", () => {
    const { shown, written } = write([
      { change: { instruction: "Look twice." } },
      { change: { name: "Temporary" } },
      { change: { name: "First" } },
      { now: { name: "Second" } },
    ]);
    expect(written).toEqual({ instruction: "Look twice." });
    expect(shown).toMatchObject({ name: "Second", instruction: "Look twice." });
  });

  it("is not theirs either when they changed it back to what someone else saved", () => {
    const { shown, written } = write([
      { change: { instruction: "Look twice." } },
      { now: { name: "Second" } },
      { change: { name: "Second one" } },
      { change: { name: "Second" } },
      { now: { name: "Third" } },
    ]);
    expect(written).toEqual({ instruction: "Look twice." });
    expect(shown.name).toBe("Third");
  });

  it("is theirs over the change of someone else, and can be that again", () => {
    const theirs = write([{ change: { name: "Mine" } }, { now: { name: "Second" } }]);
    expect(theirs).toMatchObject({ shown: { name: "Mine" }, written: { name: "Mine" } });
    const again = write([
      { change: { name: "Mine" } },
      { change: { name: "First" } },
      { now: { name: "Second" } },
      { change: { name: "First" } },
    ]);
    expect(again.written).toEqual({ name: "First" });
  });

  it("keeps the letters as someone types them, also a space at the end", () => {
    const { shown, written } = write([{ change: { name: "First " } }]);
    expect(shown.name).toBe("First ");
    expect(written).toEqual({});
  });
});
