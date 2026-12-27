import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { IMAGE } from "./docker-setup.ts";
import { docker, test } from "./harness.ts";
import type { Computer } from "./harness.ts";

/**
 * Adds the numbers for docs/research/computer-measurements.md to the file that MEASURE names, as in
 * `MEASURE=numbers.txt pnpm run test:computer`.
 */
const note = (...lines: Array<string>) =>
  appendFileSync(process.env.MEASURE ?? "", lines.map((line) => line + "\n").join(""));

const noteLoad = (what: string) =>
  note(`${what}: ${cpus().length} cores, load of the last minute ${loadavg()[0]?.toFixed(1)}`);

const PAGES = ["https://en.wikipedia.org/wiki/Vienna", "https://github.com/nodejs/node"];

const summary = (values: Array<number>, unit: string) => {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (index: number) => Math.round(sorted.at(index) ?? 0);
  const middle = at(Math.floor(sorted.length / 2));
  return `median ${middle} ${unit}, ${at(0)} to ${at(-1)}, ${sorted.length} runs`;
};

async function timed<Result>(work: () => Promise<Result>) {
  const start = performance.now();
  await work();
  return performance.now() - start;
}

const isAwake = (computer: Computer) => computer.call("GET", "/status");

const openPages = async (computer: Computer) => {
  for (const [index, url] of PAGES.entries()) {
    const answer = await computer.usePage("tab" + index, { action: "open", url });
    if (!("text" in answer) || answer.text.length < 5000) {
      throw new Error("The page did not open: " + JSON.stringify(answer).slice(0, 300));
    }
  }
};

/** What the kernel counts for the container, without files it could drop at any time. */
async function memoryOf(computer: Computer) {
  const read = async (what: string) => Number((await computer.run(what)).output.trim()) / 1024 ** 2;
  const total = await read("cat /sys/fs/cgroup/memory.current");
  const files = await read("awk '$1 == \"inactive_file\" { print $2 }' /sys/fs/cgroup/memory.stat");
  return total - files;
}

const run = (command: string) => execFileSync("sh", ["-c", command], { encoding: "utf8" });

test("image", () => {
  const unpacked = run(`docker run --rm --entrypoint du ${IMAGE} -sxm /`).split("\t")[0];
  const packed = run(`docker save ${IMAGE} | wc -c`);
  note(`Image: ${unpacked} MB unpacked, ${Math.round(Number(packed) / 1e6)} MB to download`);
});

test("wake", { timeout: 300_000 }, async ({ createComputer }) => {
  noteLoad("Before waking");
  const cold: Array<number> = [];
  const warm: Array<number> = [];
  const start: Array<number> = [];
  const page: Array<number> = [];
  for (let round = 0; round < 7; round += 1) {
    const computer = await createComputer();
    cold.push(await timed(() => isAwake(computer)));
    await computer.call("POST", "/sleep");
    await computer.sleeps();
    start.push(await timed(computer.wake));
    await isAwake(computer);
    page.push(
      await timed(() => computer.usePage("a", { action: "open", url: "data:text/html,<h1>Hi" })),
    );
    await computer.call("POST", "/sleep");
    await computer.sleeps();
    warm.push(await timed(() => isAwake(computer)));
    await computer.remove();
  }
  note(
    "First start of a new container: " + summary(cold, "ms"),
    "Wake from sleep: " + summary(warm, "ms"),
    "Of that, until Docker has started the container: " + summary(start, "ms"),
    "First page after waking, with the desktop and the browser: " + summary(page, "ms"),
  );
});

test("memory", { timeout: 300_000 }, async ({ createComputer }) => {
  noteLoad("Before memory");
  const computers = await Promise.all([1, 2, 3, 4].map(() => createComputer()));
  const [first] = computers;
  if (first) {
    note(`Only the control server: ${Math.round(await memoryOf(first))} MB`);
  }
  for (const computer of computers) {
    await openPages(computer);
    await sleep(5000);
    if (computer === first) {
      note(`One computer with two pages: ${Math.round(await memoryOf(computer))} MB`);
    }
  }
  const all = await Promise.all(computers.map(memoryOf));
  const total = Math.round(all.reduce((sum, value) => sum + value, 0));
  note(`Four at once: ${total} MB, ${all.map(Math.round).join(", ")}`);
  const { body } = await docker("GET", "/info");
  note("Docker: " + JSON.stringify(body, ["ServerVersion", "OperatingSystem", "MemTotal"]));
});

test("one, four and eight tabs", { timeout: 180_000 }, async ({ createComputer }) => {
  noteLoad("Before opening tabs");
  const computer = await createComputer();
  await computer.startSite();
  for (let count = 1; count <= 8; count += 1) {
    const answer = await computer.usePage("tab" + count, {
      action: "open",
      url: "http://127.0.0.1:8000/long",
    });
    if (!("text" in answer) || !answer.text.includes("Row 0") || answer.next === null) {
      throw new Error("Page " + count + " did not open.");
    }
    if ([1, 4, 8].includes(count)) {
      await sleep(5000);
      note(`${count} open: ${Math.round(await memoryOf(computer))} MiB`);
    }
  }
});
