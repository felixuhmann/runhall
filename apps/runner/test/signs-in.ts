import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { onTestFinished } from "vite-plus/test";
import { accountIn, changeLogin } from "../src/chatgpt/login.ts";
import type { ChatGptLogin } from "../src/chatgpt/login.ts";
import { tokenFor } from "../src/chatgpt/tokens.ts";
import { chatgpt } from "../src/commands/chatgpt.ts";
import { saveDevice } from "../src/device/folder.ts";
import { thisHost } from "../src/system/host.ts";
import { startOpenAi } from "./openai.ts";

export const press = (at: string, button: string, form: Record<string, string> = {}) =>
  fetch(at + button, { method: "POST", body: new URLSearchParams(form) });
export const agree = { background: "yes" };
/** As a turn that begins now gets its token. */
export const tokenIn = async (folder: string, turn: string) => {
  const account = await accountIn(folder);
  return account && tokenFor(folder, turn, account);
};

/** A computer with a device whose person can sign in to a stand-in for ChatGPT. */
export async function computer() {
  const api = await startOpenAi(() => ({ text: "Hello" }));
  const data = await mkdtemp(resolve(tmpdir(), "runhall-sign-in-"));
  onTestFinished(async () => {
    api.stop();
    await rm(data, { recursive: true, force: true });
  });
  const host = { ...thisHost(), data, hasDesktop: false, chatGpt: api.endpoints };
  const id = randomUUID();
  const device = { origin: "https://runhall.example", key: "key" };
  const folder = await saveDevice(host, id, device, new Uint8Array());

  /** Runs the command. `at` is the address of its page. */
  async function open() {
    const said: Array<string> = [];
    const stop = new AbortController();
    const link = Promise.withResolvers<string>();
    const over = chatgpt(host, id, {
      signal: stop.signal,
      say: (line) => {
        said.push(line);
        const [found] = /http:\/\/127\S+\/$/mu.exec(line) ?? [];
        if (found) {
          link.resolve(found);
        }
      },
    });
    over.catch(link.reject);
    onTestFinished(async () => {
      stop.abort();
      await over.catch(() => undefined);
    });
    return { at: await link.promise, said, over, stop };
  }
  const login = () =>
    changeLogin<ChatGptLogin | null>(folder, (now) => Promise.resolve({ next: now, result: now }));
  /** Signs in, and returns what the page says. */
  async function signIn(form: Record<string, string> = agree) {
    const { at, over, stop } = await open();
    const page = await press(at, "start", form);
    const words = await page.text();
    if (page.ok) {
      await over;
    } else {
      stop.abort();
    }
    return words;
  }
  return { api, host, id, folder, open, login, signIn };
}
