// Draws every screen from the answers that answers.spec.ts kept. It needs only the web app.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Page, Request } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { ANSWERS, harOf, recorded } from "./folder.ts";

const { SCREENS: folder = "" } = process.env;
const { at, visits } = recorded.parse(JSON.parse(readFileSync(ANSWERS + "/recorded.json", "utf8")));

/** Higher than a real window, because most screens scroll in a part of their own. */
const SIZES = { wide: { width: 1280, height: 1400 }, narrow: { width: 390, height: 1400 } };
/** Screens that one browser draws after the other. */
const AT_ONCE = 6;

const nameOf = (path: string) =>
  path
    .replaceAll(/[0-9a-f]{8}-[0-9a-f-]{27}/gu, "id")
    .replaceAll(/[^a-zA-Z0-9]+/gu, "-")
    .replaceAll(/^-|-$/gu, "") || "start";

/** Takes pictures until three in a row are the same, so that nothing is still on its way. */
async function settled(page: Page) {
  let last: Buffer = Buffer.alloc(0);
  let same = 0;
  await expect
    .poll(
      async () => {
        const next = await page.screenshot({ animations: "disabled", caret: "hide" });
        same = next.equals(last) ? same + 1 : 0;
        last = next;
        return same;
      },
      { intervals: [100], timeout: 20_000 },
    )
    .toBeGreaterThanOrEqual(2);
  return last;
}

const screens = visits.flatMap(({ who, paths, unsent }) =>
  [
    ...paths.map((path) => ({ path, name: nameOf(path), unsent: null })),
    ...unsent.map((path) => ({
      path,
      name: nameOf(path) + "-unsent",
      unsent: "Can you look at May too?",
    })),
  ].map(({ name, ...screen }, index) => ({
    who,
    ...screen,
    name: `${who}-${String(index + 1).padStart(3, "0")}-${name}`,
  })),
);

/** Sends these words, if any. No answer was recorded, so they fail like those without a connection. */
async function sendInVain(page: Page, words: string | null) {
  if (words === null) {
    return;
  }
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await box.fill(words);
  const failed = page.waitForEvent("requestfailed", isMessage);
  await box.press("Enter");
  await failed;
  await expect(box).toHaveValue(words);
}
const isMessage = (request: Request) =>
  request.method() === "POST" && request.url().endsWith("/messages");

for (const [size, viewport] of Object.entries(SIZES)) {
  for (const { who } of visits) {
    const all = screens.filter((screen) => screen.who === who);
    for (let first = 0; first < all.length; first += AT_ONCE) {
      test(`${size} screens of the ${who} from ${first + 1}`, async ({ browser }) => {
        mkdirSync(folder, { recursive: true });
        const context = await browser.newContext({
          viewport,
          reducedMotion: "reduce",
          locale: "en-US",
          timezoneId: "Europe/Vienna",
        });
        // A screen can show the same without an answer, as when it asks for something new. So a request
        // that nobody recorded fails the drawing. The routes that are added last come first. A thread
        // asks once more while its page is left, which passes the routes and comes after the picture.
        const unknown: Array<string> = [];
        await context.route("**/api/**", async (route) => {
          const request = route.request();
          if (!isMessage(request)) {
            unknown.push(`${request.method()} ${new URL(request.url()).pathname}`);
          }
          await route.abort();
        });
        await context.routeFromHAR(harOf(who), { url: "**/api/**", notFound: "fallback" });
        await context.route("**/api/**/stream", () => undefined);
        const page = await context.newPage();
        await page.clock.setFixedTime(at);
        for (const { path, name, unsent } of all.slice(first, first + AT_ONCE)) {
          await page.goto(path);
          // oxlint-disable-next-line playwright/no-networkidle -- all answers come from a file, and none may be missing
          await page.waitForLoadState("networkidle");
          await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          await sendInVain(page, unsent);
          await page.mouse.move(0, 0);
          const picture = await settled(page);
          expect(unknown, `requests of ${path} without an answer`).toEqual([]);
          writeFileSync(`${folder}/${size}-${name}.png`, picture);
        }
        await context.close();
      });
    }
  }
}
