import { once } from "node:events";
import type { IncomingMessage } from "node:http";
import { Agent, get } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, it, onTestFinished } from "vite-plus/test";
import { startOpenAi } from "./openai.ts";

// Codex keeps its connection on some computers only, so a turn of Codex does not prove this everywhere.
it("keeps a connection open while the call of a turn takes long", { timeout: 20_000 }, async () => {
  const api = await startOpenAi(() => ({ text: "Done" }));
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  onTestFinished(() => {
    agent.destroy();
    api.stop();
  });
  const ask = async () => {
    const asked = get(api.endpoints.api + "/models", { agent });
    // eslint-disable-next-line typescript/no-unsafe-type-assertion -- "response" comes with this.
    const [answer] = (await once(asked, "response")) as [IncomingMessage];
    await answer.resume().toArray();
    return asked.reusedSocket;
  };
  expect(await ask()).toBe(false);
  // By itself Node closes it after 6 seconds.
  await sleep(7000);
  expect(await ask()).toBe(true);
});
