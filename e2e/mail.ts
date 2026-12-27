import { expect } from "@playwright/test";
import { z } from "zod";

const search = z.object({
  messages: z.array(z.object({ ID: z.string(), Subject: z.string() })),
});
const message = z.object({ Text: z.string() });

async function read(path: string) {
  const response = await fetch(process.env.MAILPIT_URL + "/api/v1/" + path);
  return response.json() as Promise<unknown>;
}

/** Waits for the nth email to this address and returns the first link in it. */
export async function linkFor(email: string, nth = 1): Promise<string> {
  // Without a limit Mailpit gives 50, and one person of the tests can get more.
  const found = async () =>
    search.parse(await read("search?limit=1000&query=" + encodeURIComponent('to:"' + email + '"')))
      .messages;
  await expect.poll(async () => (await found()).length, { timeout: 10_000 }).toBe(nth);
  const [newest] = await found();
  const { Text } = message.parse(await read("message/" + newest?.ID));
  const [link] = /https?:\/\/\S+/u.exec(Text) ?? [];
  if (!link) {
    throw new Error("No link in the email to " + email);
  }
  return link;
}
