import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { say, status } from "./state.ts";

/** The mail catcher leaves the list out while it does not answer. */
const results = z.object({ messages: z.array(z.object({ ID: z.string() })).default([]) });
const message = z.object({ Subject: z.string(), Text: z.string() });

/** The newest email to an address, once at least `count` have arrived. */
async function newestEmail(email: string, count = "1") {
  const api = process.env.MAILPIT_URL + "/api/v1/";
  const search = api + "search?query=" + encodeURIComponent('to:"' + email + '"');
  let found: z.infer<typeof results>["messages"] = [];
  for (let tries = 0; tries < 40; tries += 1) {
    found = results.parse(JSON.parse((await status(search)).body || "{}")).messages;
    const [newest] = found;
    if (newest && found.length >= Number(count)) {
      return message.parse(JSON.parse((await status(api + "message/" + newest.ID)).body));
    }
    await sleep(250);
  }
  throw new Error("Found " + found.length + " of " + count + " emails to " + email);
}

export async function mail(email: string, count?: string) {
  const { Subject, Text } = await newestEmail(email, count);
  say(Subject + "\n\n" + Text);
}

export async function link(email: string, count?: string) {
  const { Text } = await newestEmail(email, count);
  const [url] = /https?:\/\/\S+/u.exec(Text) ?? [];
  if (!url) {
    throw new Error("No link in the newest email to " + email);
  }
  say(url);
}
