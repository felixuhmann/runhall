import { randomUUID } from "node:crypto";
import type { ReadyHarness } from "@company/shared";
import { z } from "zod";
import { tokenFor } from "../../chatgpt/tokens.ts";
import type { Host } from "../../system/host.ts";

const offered = z.object({
  models: z.array(
    z.object({
      slug: z.string().min(1).max(200),
      display_name: z.string().min(1).max(200),
      visibility: z.string(),
    }),
  ),
});

/** What OpenAI offers to this account now. `gone` when nobody is signed in to it here any more. */
export async function modelsFor(
  host: Host,
  device: string,
  account: string,
): Promise<ReadyHarness["models"] | "gone" | "refused"> {
  const asker = randomUUID();
  const ask = async () => {
    const token = await tokenFor(device, asker, account);
    return (
      token &&
      fetch(host.chatGpt.api + "/models", {
        headers: { authorization: "Bearer " + token },
        signal: AbortSignal.timeout(30_000),
      })
    );
  };
  let answer = await ask();
  if (answer && answer.status === 401) {
    answer = await ask();
  }
  if (!answer) {
    return "gone";
  }
  if (answer.status === 401) {
    return "refused";
  }
  return offered
    .parse(await answer.json())
    .models.filter(({ visibility }) => visibility === "list")
    .slice(0, 50)
    .map(({ slug, display_name: title }) => ({ name: slug, title, contextWindow: null }));
}
