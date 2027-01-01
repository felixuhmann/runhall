import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { useVersionedDraft } from "./use-versioned-draft.ts";

interface Note {
  number: number;
  title: string;
  body: string;
}
const first: Note = { number: 1, title: "Notes", body: "First" };
const byTeammate: Note = { number: 2, title: "Notes", body: "By Ana" };

const useNoteDraft = (now: Note) =>
  useVersionedDraft({
    now,
    valuesOf: ({ title, body }) => ({ title, body }),
    isSame: (one, other) => one.title === other.title && one.body === other.body,
    isNewer: (one, seen) => one.number !== seen.number,
  });
type NoteDraft = ReturnType<typeof useNoteDraft>;

/**
 * Each step sees the newest version and the draft as the screen had them. What it does is drawn before
 * the next version comes, as in a browser. Returns what is shown last.
 */
function after(...steps: Array<{ now: Note; act: (draft: NoteDraft) => void }>) {
  const shown: Array<NoteDraft> = [];
  const Probe = () => {
    const [drawn, setDrawn] = useState(0);
    const step = steps[Math.floor(drawn / 2)];
    const draft = useNoteDraft((step ?? steps.at(-1))?.now ?? first);
    shown.push(draft);
    if (step) {
      if (drawn % 2 === 0) {
        step.act(draft);
      }
      setDrawn(drawn + 1);
    }
    return null;
  };
  renderToString(createElement(Probe));
  const last = shown.at(-1);
  if (!last) {
    throw new Error("The hook was not drawn.");
  }
  return last;
}

const nothing = () => undefined;

describe("something that arrives late, such as a file that was being read", () => {
  it("is added to what someone wrote meanwhile", () => {
    let finish = nothing;
    const draft = after(
      {
        now: first,
        act: ({ write }) => {
          finish = () => {
            write(({ title }) => ({ title: `${title}, late` }));
          };
        },
      },
      { now: first, act: ({ write }) => write({ body: "Second" }) },
      { now: first, act: () => finish() },
    );
    expect(draft.values).toEqual({ title: "Notes, late", body: "Second" });
  });

  it("is added to what was saved meanwhile, not to the version before it", () => {
    const saved = { ...first, number: 2, body: "Second" };
    let finish = nothing;
    const draft = after(
      {
        now: first,
        act: ({ write }) => {
          finish = () => {
            write(({ title }) => ({ title: `${title}, late` }));
          };
        },
      },
      { now: first, act: ({ write }) => write({ body: "Second" }) },
      { now: saved, act: ({ settle }) => settle(saved, { title: "Notes", body: "Second" }) },
      { now: saved, act: () => finish() },
    );
    expect(draft.values).toEqual({ title: "Notes, late", body: "Second" });
    expect(draft.from).toBe(saved);
  });
});

it("says that someone else saved while there is a change", () => {
  const draft = after(
    { now: first, act: ({ write }) => write({ body: "Changed" }) },
    { now: byTeammate, act: nothing },
  );
  expect(draft.isBehind).toBe(true);
  expect(draft.from).toBe(first);
});
