import { expect, it } from "vite-plus/test";
import { nextRevision } from "./pages.rules.ts";

const startedAt = new Date("2027-01-05T09:00:00Z");
const after = (minutes: number) => new Date(startedAt.getTime() + minutes * 60_000);
const last = { revision: 4, savedById: "ana", runId: null, startedAt };
const ana = { id: "ana", runId: null };

it("keeps the saves of one author as one version for ten minutes from where they began", () => {
  const same = { next: { number: 5, startedAt }, replaces: 4 };
  expect(nextRevision(last, ana, after(9.9))).toEqual(same);
  expect(nextRevision(last, ana, after(10))).toEqual({ next: { number: 5 }, replaces: null });
});

it("keeps the first version, that of someone else and that of another run", () => {
  const isNew = { next: { number: 5 }, replaces: null };
  expect(nextRevision({ ...last, revision: 1 }, ana, after(1)).replaces).toBeNull();
  expect(nextRevision(last, { id: "zoe", runId: null }, after(1))).toEqual(isNew);
  const agent = { ...last, savedById: "scout", runId: "first" };
  expect(nextRevision(agent, { id: "scout", runId: "second" }, after(1))).toEqual(isNew);
});
