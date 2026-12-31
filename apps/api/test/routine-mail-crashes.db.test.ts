import { endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import { modelServer, read, stored } from "./harness.ts";
import { addMailRoutine, comeDue, connectMail, office, untilLast } from "./routines.ts";
import { noticeLostWorkersAfter, startWorkerProcess } from "./worker-process.ts";

it(
  "sends an email once when the worker dies before the mail server answers, and says that it is unknown",
  { timeout: 120_000 },
  async () => {
    modelServer.mail.reset();
    const at = await office();
    const mail = await connectMail(at.mira, at);
    await noticeLostWorkersAfter(3);
    const first = await startWorkerProcess();
    const id = await addMailRoutine(at.mira, at);
    await comeDue(id, new Date(Date.now() - 60 * 60_000));
    const run = await untilLast(at.mira, at, id, "waits");
    const [card] = (await read(at.mira, run)).requests;
    modelServer.mail.answer = "silent";
    await at.mira.ask(
      endpoints.decide,
      { workspaceId: at.workspaceId, requestId: card?.id ?? "" },
      { decision: "allow", allowance: "routine" },
    );
    await vi.waitFor(() => expect(mail.sent()).toBe(1));
    await first.end("SIGKILL");
    modelServer.mail.answer = "ok";

    await Promise.all([startWorkerProcess(), startWorkerProcess()]);
    await untilLast(at.mira, at, id, "done");
    const { requests } = await read(at.mira, run);
    expect(requests).toMatchObject([{ connected: "unknown", allowance: "routine" }]);
    expect(mail.sent()).toBe(1);

    // Without a card in the next run it is the same.
    modelServer.mail.answer = "silent";
    await comeDue(id);
    await vi.waitFor(() => expect(mail.sent()).toBe(2));
    expect((await stored(at.workspaceId)).requests).toHaveLength(1);
  },
);
