import { endpoints } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { askPerson, calls, jay, MONTH, onlyCard, owner, team } from "./cards.ts";
import { join, person, untilRead, untilRun } from "./harness.ts";
import { cloned, countedNow, inTime, organize } from "./threads.ts";

/** Alone in its file, so that the database last counted a handful of threads. */
it("shows 200 open cards and the news among 5,000 threads in well under a second", async () => {
  const { workspaceId, ask } = await team();
  const flag = calls({ name: "flag_result", input: { line: "The report is ready" } });
  const [asking, read, unread, foreign] = await Promise.all([
    ask(calls(askPerson(MONTH))),
    ask(flag),
    ask(flag),
    ask(calls(askPerson(MONTH))),
  ]);
  await onlyCard(asking);
  await onlyCard(foreign);
  await untilRun(owner, read, "complete");
  await untilRun(owner, unread, "complete");
  await organize(owner, foreign, { action: "assign", userId: jay.id });
  // The only one who had read a thread is gone, so the database counts that nobody ever does.
  const gone = await person("Ada");
  await join(owner, workspaceId, gone);
  await gone.ask(endpoints.readThread, read, { through: inTime(0) });
  await owner.ask(endpoints.removeMember, { workspaceId, userId: gone.id }, null);
  await countedNow();
  await owner.ask(endpoints.readThread, read, { through: inTime(0) });
  // Otherwise the workers read the passages of all copies meanwhile.
  await untilRead();

  await cloned(asking, 199);
  await cloned(foreign, 200);
  await cloned(read, 2300);
  await cloned(unread, 2300);
  for (const who of [owner, jay]) {
    const times: Array<number> = [];
    // Until one is fast, because other tests that run beside this one slow down some of them.
    for (let round = 0; round < 20 && !times.some((time) => time < 1000); round++) {
      const start = performance.now();
      const { waiting, news } = await who.ask(endpoints.inbox, { workspaceId }, null);
      times.push(Math.round(performance.now() - start));
      expect([waiting.length, news.length]).toEqual(who === owner ? [200, 50] : [201, 0]);
    }
    console.info(`The inbox took ${times.join(", ")} ms`);
    expect(Math.min(...times)).toBeLessThan(1000);
  }
});
