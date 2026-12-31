// Pictures of every screen, to see what a change of CSS or components does to the looks.
//
//   pnpm run screens:record before     draws all screens of this commit into .local/screens/before
//   pnpm run screens:record after      the same after the change, from the same answers of the server
//   pnpm run screens:compare before after
//
// The first run fills a workspace and keeps every answer of the server. Later runs need only the web
// app. Add --new to fill it again, and then draw both sides again. Git leaves all of it alone.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { chromium } from "@playwright/test";

const ROOT = ".local/screens";
const ANSWERS = join(ROOT, "answers");

function playwright(args: Array<string>, env = {}) {
  const { status } = spawnSync("node_modules/.bin/playwright", ["test", ...args], {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  if (status !== 0) {
    throw new Error("The pictures are not complete.");
  }
}

function folderOf(name?: string) {
  if (!name || name !== basename(name) || name === "answers" || name.startsWith(".")) {
    throw new Error("Give the pictures a plain name, such as before.");
  }
  return join(ROOT, name);
}

function record(name?: string, ...flags: Array<string>) {
  const folder = folderOf(name);
  if (flags.includes("--new") || !existsSync(join(ANSWERS, "recorded.json"))) {
    rmSync(ANSWERS, { recursive: true, force: true });
    playwright(["--project=screens"]);
  }
  rmSync(folder, { recursive: true, force: true });
  playwright(["--config=playwright.screens.config.ts"], { SCREENS: folder });
  process.stdout.write(`${readdirSync(folder).length} pictures in ${folder}\n`);
}

type Pair = [string, string];

/** How many pixels differ. Null when the pictures have different sizes. Runs in a browser. */
async function countPixels([one, other]: Pair) {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- The browser gets only this function.
  const decode = async (data: string) => {
    const answer = await fetch("data:image/png;base64," + data);
    const image = await createImageBitmap(await answer.blob());
    const { width, height } = image;
    const context = new OffscreenCanvas(width, height).getContext("2d");
    if (!context) {
      throw new Error("This browser cannot draw");
    }
    context.drawImage(image, 0, 0);
    const { buffer } = context.getImageData(0, 0, width, height).data;
    return { width, height, pixels: new Uint32Array(buffer) };
  };
  const [first, second] = await Promise.all([decode(one), decode(other)]);
  if (first.width !== second.width || first.height !== second.height) {
    return null;
  }
  return first.pixels.reduce(
    (sum, pixel, index) => sum + (pixel === second.pixels[index] ? 0 : 1),
    0,
  );
}

async function compare(first?: string, second?: string) {
  const [before, after] = [folderOf(first), folderOf(second)];
  const [old, now] = [readdirSync(before), readdirSync(after)];
  const found = [
    ...old.flatMap((file) => (now.includes(file) ? [] : [`${file}: only in ${before}`])),
    ...now.flatMap((file) => (old.includes(file) ? [] : [`${file}: only in ${after}`])),
  ];
  const both = old.filter((file) => now.includes(file)).toSorted();
  const changed = both.flatMap((file) => {
    const pictures: Pair = [
      readFileSync(join(before, file), "base64"),
      readFileSync(join(after, file), "base64"),
    ];
    return pictures[0] === pictures[1] ? [] : [{ file, pictures }];
  });
  if (changed.length > 0) {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    for (const { file, pictures } of changed) {
      const count = await page.evaluate(countPixels, pictures);
      if (count !== 0) {
        found.push(`${file}: ${count === null ? "another size" : count + " pixels"}`);
      }
    }
    await browser.close();
  }
  process.stdout.write(
    [...found, `${both.length} screens compared, ${found.length} differ`, ""].join("\n"),
  );
  if (found.length > 0) {
    process.exitCode = 1;
  }
}

const [command, ...names] = process.argv.slice(2);
if (command === "record") {
  record(...names);
} else if (command === "compare") {
  await compare(...names);
} else {
  throw new Error("Use record or compare.");
}
