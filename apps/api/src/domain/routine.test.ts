import { expect, it } from "vite-plus/test";
import { routineMessage, stateAfter } from "./routine.ts";
import type { RoutineStarted } from "./routine.ts";

it("does not pause one whose work is over, and runs it again only when someone resumes it", () => {
  expect(stateAfter("on", "pause")).toBe("paused");
  expect(stateAfter("paused", "pause")).toBe("paused");
  expect(stateAfter("paused", "resume")).toBe("on");
  expect(stateAfter("on", "stop")).toBe("finished");
  expect(stateAfter("paused", "stop")).toBe("finished");
  expect(stateAfter("finished", "pause")).toBe("finished");
  expect(stateAfter("finished", "resume")).toBe("on");
});

const started: RoutineStarted = {
  routine: { id: "aaaaaaaa-6f0c-4d0e-9d3b-0a4a3c1f7e11", name: "Late issues" },
  text: "Tell which issues are late.",
  at: "2027-01-08T15:00:00.000Z",
  timeZone: "Europe/Vienna",
  startedBy: "time",
  isBack: false,
  isLast: false,
  last: null,
};

it("tells the agent the instruction, the time where the routine lives, and that nobody is watching", () => {
  const words = routineMessage(started);
  expect(words).toContain("“Late issues”");
  expect(words).toContain("Tell which issues are late.");
  expect(words).toContain("January 8, 2027 at 4:00 PM");
  expect(words).toContain("Europe/Vienna");
  expect(words).toContain("It started by itself.");
  expect(words).toContain("Nobody is watching this thread");
  expect(words).toContain("flag_result");
  expect(words).toContain("It is the first run.");
  expect(routineMessage({ ...started, startedBy: "hand" })).toContain("started it by hand");
});

it("tells the agent what the last run answered, and how it ended", () => {
  const last = {
    at: "2027-01-01T15:00:00.000Z",
    state: "stopped" as const,
    text: "Two are late.",
    threadId: "bbbbbbbb-6f0c-4d0e-9d3b-0a4a3c1f7e11",
  };
  const words = routineMessage({ ...started, last });
  expect(words).toContain("in thread bbbbbbbb-6f0c-4d0e-9d3b-0a4a3c1f7e11");
  expect(words).toContain("A person stopped it. It answered:\nTwo are late.");
  expect(words).not.toContain("It is the first run.");
  expect(routineMessage({ ...started, last: { ...last, state: "done", text: "" } })).toContain(
    "It has no answer.",
  );
});

it("tells the agent that it is back in a thread, and what to do in its last run", () => {
  const back = routineMessage({ ...started, isBack: true });
  expect(back).toContain("You are back in this thread.");
  expect(back).toContain("look again at what can have changed");
  expect(back).not.toContain("It is the first run.");
  expect(back).toContain("end it with control_routine and stop");
  const last = routineMessage({ ...started, isBack: true, isLast: true });
  expect(last).toContain("This is its last run, so there is something to say in any case");
  expect(last).toContain("You cannot add or change routines here.");
  expect(last).not.toContain("end it with control_routine");
  expect(routineMessage(started)).not.toContain("You are back");
});
