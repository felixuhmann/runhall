import { expect, it } from "vite-plus/test";
import { afterFailure, looksDue, minutesAfter, startKey } from "./watches.rules.ts";

const now = new Date("2027-01-11T09:00:00.000Z");
const hourly = { every: 60 };

it("knows a start by its tool and input, in any order and with any interval", () => {
  const start = { tool: "find_mail", input: { query: "is:unread", in: { box: "a", page: 1 } } };
  const same = { tool: "find_mail", input: { in: { page: 1, box: "a" }, query: "is:unread" } };
  expect(startKey(same)).toBe(startKey(start));
  expect(startKey({ ...start, input: { query: "is:unread" } })).not.toBe(startKey(start));
  expect(startKey({ ...start, tool: "find_notes" })).not.toBe(startKey(start));
});

it("looks again soon after a failure that can pass, and tells people after five", () => {
  const away = { because: "away", reason: "Mail. The server did not answer." } as const;
  const first = afterFailure({ failures: 0, problem: null }, away, hourly, now);
  expect(first).toEqual({ failures: 1, problem: null, nextAt: minutesAfter(now, 15) });
  expect(afterFailure({ failures: 3, problem: null }, away, hourly, now).problem).toBeNull();
  expect(afterFailure({ failures: 4, problem: null }, away, hourly, now)).toEqual({
    failures: 5,
    problem: { reason: away.reason, at: now.toISOString() },
    nextAt: minutesAfter(now, 60),
  });
});

it("tells at once what lasts until someone acts, and the same is no news again", () => {
  const out = { because: "signed_out", reason: "Mail is signed out." } as const;
  const { failures, problem } = afterFailure({ failures: 0, problem: null }, out, hourly, now);
  expect(problem).toEqual({ reason: out.reason, at: now.toISOString() });
  const later = minutesAfter(now, 60);
  expect(afterFailure({ failures, problem }, out, hourly, later).problem).toEqual(problem);
  const away = { because: "away", reason: "Mail. The server did not answer." } as const;
  expect(afterFailure({ failures, problem }, away, hourly, later).problem).toEqual({
    reason: away.reason,
    at: later.toISOString(),
  });
});

it("should have looked again after the interval, however often the look was put off", () => {
  const start = (tool: string, every: number) =>
    ({ on: "change", tool, input: {}, every, name: tool }) as const;
  const when = [start("find_mail", 60), start("find_notes", 1440)];
  const looked = (tool: string, minutes: number, failures = 0) => ({
    start: startKey({ tool, input: {} }),
    at: minutesAfter(now, -minutes).toISOString(),
    failures,
  });
  const long = minutesAfter(now, -10_000);
  const both = [looked("find_mail", 100), looked("find_notes", 200)];
  expect(looksDue(when, both, long)).toEqual(minutesAfter(now, -40));
  expect(looksDue(when, [looked("find_mail", 100, 2)], long)).toEqual(minutesAfter(now, -25));
  // While it was paused nobody had to look.
  expect(looksDue(when, both, now)).toEqual(now);
  expect(looksDue([], both, long)).toBeNull();
});
