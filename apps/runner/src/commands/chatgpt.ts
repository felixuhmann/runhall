import { resolve } from "node:path";
import { USAGE } from "../chatgpt/pages.ts";
import { openSignInPage } from "../chatgpt/server.ts";
import type { SignInEnd } from "../chatgpt/server.ts";
import { DEVICES, isDeviceFolder, readDevice } from "../device/folder.ts";
import { openInBrowser } from "../system/host.ts";
import type { Host } from "../system/host.ts";

function wordsFor(end: SignInEnd) {
  if (end.did === "signed_in") {
    return "You're using your ChatGPT plan. Manage usage: " + USAGE;
  }
  const goodbye = end.isConfirmed
    ? "Signed out."
    : "Signed out here. ChatGPT did not confirm it, so also disconnect Runhall in your ChatGPT settings.";
  return end.did === "signed_out" ? goodbye : "Work while you are away is switched off. " + goodbye;
}

/**
 * Lets the person at this computer sign in to ChatGPT for one device, or sign out. It opens a page
 * of its own, because OpenAI wants its button and the consent on one, and returns once that is done.
 */
export async function chatgpt(
  host: Host,
  id: string,
  { say, signal }: { say: (line: string) => void; signal: AbortSignal },
): Promise<void> {
  const folder = resolve(host.data, DEVICES, id);
  const device = isDeviceFolder(folder) ? readDevice(folder) : null;
  if (!device) {
    throw new Error("This computer does not have that device. Use the command from Your devices.");
  }
  const over = Promise.withResolvers<string>();
  const { port, link, close } = await openSignInPage(folder, {
    auth: host.chatGpt.auth,
    origin: device.origin,
    onEnd: (end) => {
      over.resolve(wordsFor(end));
    },
  });
  const stop = () => {
    over.resolve("Nothing changed.");
  };
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) {
    stop();
  } else {
    say(`\n  Open   ${link}\n`);
    openInBrowser(host, link);
    if (!host.hasDesktop) {
      say(
        `On another computer, run this first, with the name of this one, and keep it open:\n  ssh -L ${port}:127.0.0.1:${port} <this computer>\n`,
      );
    }
  }
  try {
    say(await over.promise);
  } finally {
    close();
  }
}
