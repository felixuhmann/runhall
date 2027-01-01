import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { expect } from "@playwright/test";
import type { Locator, Page, WebSocket } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { databaseUrl } from "../scripts/fresh-database.mts";
import { computerOf } from "../scripts/stack/remove-computers.ts";
import { allowError, callApi, messageBox, pickModel, test, workspaceIn } from "./person.ts";

/** An agent that everyone in the workspace uses together. Returns the path of its page. */
async function publicAgent(owner: Page, workspace: string, model = "works") {
  await pickModel(owner, workspace, model);
  const workspaceId = workspaceIn(workspace);
  const { default: chosen } = await callApi(owner, api.models.listChoices, { workspaceId }, null);
  const target = { workspaceId, agentId: crypto.randomUUID() };
  await callApi(owner, api.agents.create, target, {
    name: "Payroll",
    face: "🧮",
    instructions: "Prepare payroll.",
    model: chosen,
    skillIds: [],
    access: { kind: "public", reads: [], edits: [] },
  });
  return `${workspace}/agents/${target.agentId}`;
}

const add = (page: Page, ...files: Array<{ name: string; text: string }>) =>
  page
    .getByLabel("Files to add")
    .setInputFiles(
      files.map(({ name, text }) => ({ name, mimeType: "text/html", buffer: Buffer.from(text) })),
    );

const files = (page: Page) => page.getByRole("list", { name: "Files" });

test("files go along with a message, and everyone in the thread can download them", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(await publicAgent(mira, workspace));
  await expect(mira.getByRole("button", { name: "Add files", exact: true })).toBeEnabled();
  await add(mira, { name: "wages.html", text: "<h1>Wages</h1>" }, { name: "old.csv", text: "1" });
  await expect(files(mira)).toContainText("14 bytes");
  await mira.getByRole("button", { name: "Remove old.csv" }).click();
  await messageBox(mira).fill("Check these");
  await mira.getByRole("button", { name: "Send" }).click();
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(files(mira)).toHaveCount(1);
  await expect(files(mira).getByRole("listitem")).toHaveCount(1);

  await ana.goto(mira.url());
  const downloading = ana.waitForEvent("download");
  await ana.getByRole("link", { name: "Download wages.html" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("wages.html");
  await expect(readFile(await download.path(), "utf8")).resolves.toBe("<h1>Wages</h1>");

  // A second one with the same name gets a name of its own.
  await add(ana, { name: "wages.html", text: "Newer" });
  await expect(ana.getByText("5 bytes")).toBeVisible();
  await messageBox(ana).fill("Take this one");
  await ana.getByRole("button", { name: "Send" }).click();
  await expect(mira.getByRole("link", { name: "Download wages 2.html" })).toBeVisible();
});

test("a file or a message that does not arrive keeps what someone chose", async ({
  team: { mira, workspace },
}) => {
  await mira.goto(await publicAgent(mira, workspace));
  await mira.route("**/api/workspaces/*/files/*", (route) => route.abort(), { times: 1 });
  await add(mira, { name: "wages.csv", text: "12" });
  await expect(files(mira).getByRole("alert")).toBeVisible();
  await messageBox(mira).fill("Check this");
  await mira.getByRole("button", { name: "Send" }).click();
  await expect(mira.getByText("A file was not uploaded.")).toBeVisible();
  await expect(messageBox(mira)).toHaveValue("Check this");
  await mira.getByRole("button", { name: "Upload wages.csv again" }).click();
  await expect(files(mira)).toContainText("2 bytes");

  await mira.route("**/api/workspaces/*/conversations/*", (route) => route.abort(), { times: 1 });
  await mira.getByRole("button", { name: "Send" }).click();
  await expect(messageBox(mira)).toHaveValue("Check this");
  await expect(files(mira)).toContainText("wages.csv");
  await mira.getByRole("button", { name: "Send" }).click();
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(mira.getByRole("link", { name: "Download wages.csv" })).toBeVisible();
});

test("files go without words, in a new thread and in an open one", async ({
  team: { mira, workspace },
}) => {
  await mira.goto(await publicAgent(mira, workspace));
  await expect(mira.getByRole("button", { name: "Add files", exact: true })).toBeEnabled();
  await expect(mira.getByRole("button", { name: "Send" })).toBeDisabled();
  await add(mira, { name: "wages.csv", text: "12" });
  await expect(files(mira)).toContainText("2 bytes");
  await mira.getByRole("button", { name: "Send" }).click();
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(mira.getByRole("link", { name: "Download wages.csv" })).toBeVisible();
  // In the sidebar it has the name of the file.
  const threads = mira.getByRole("navigation", { name: "Threads" });
  await expect(threads.getByRole("link", { name: /wages\.csv/u })).toBeVisible();

  await add(mira, { name: "hours.csv", text: "345" });
  await expect(files(mira).last()).toContainText("3 bytes");
  await messageBox(mira).press("Enter");
  await expect(mira.getByRole("link", { name: "Download hours.csv" })).toBeVisible();
  // Nothing stands above the files where the words would be.
  const message = files(mira).last().locator("xpath=..");
  await expect(message.locator("> div")).toHaveCount(0);
});

/** Holds back what a page asks for. Returns how much waits, and how to let all of it go. */
async function hold(page: Page, url: string) {
  let isHeld = true;
  let waiting = 0;
  await page.route(url, async (route) => {
    waiting += 1;
    while (isHeld) {
      await sleep(50);
    }
    waiting -= 1;
    await route.continue();
  });
  return {
    waiting: () => waiting,
    letGo: () => {
      isHeld = false;
    },
  };
}

/** Pastes or drops a file into the message, and returns whether the page dealt with it itself. */
const give = (page: Page, how: "paste" | "drop", text = "") =>
  page
    .getByRole("main")
    .getByRole("textbox")
    .evaluate(
      (field, [kind, plain]) => {
        const data = new DataTransfer();
        data.items.add(new File(["1"], `${kind}.csv`));
        if (plain !== "") {
          data.setData("text/plain", plain);
        }
        const options = { bubbles: true, cancelable: true };
        const event =
          kind === "paste"
            ? new ClipboardEvent("paste", { ...options, clipboardData: data })
            : new DragEvent("drop", { ...options, dataTransfer: data });
        field.dispatchEvent(event);
        return event.defaultPrevented;
      },
      [how, text] as const,
    );

test("nothing is added to a first message while it is being sent", async ({
  team: { mira, workspace },
}) => {
  await mira.goto(await publicAgent(mira, workspace));
  await expect(mira.getByRole("button", { name: "Add files", exact: true })).toBeEnabled();
  const sending = await hold(mira, "**/api/workspaces/*/conversations/*");
  await messageBox(mira).fill("Check this");
  await mira.getByRole("button", { name: "Send" }).click();
  await expect.poll(sending.waiting).toBe(1);
  await expect(messageBox(mira)).toBeDisabled();
  await expect(mira.getByRole("button", { name: "Add files", exact: true })).toBeDisabled();
  await expect(give(mira, "drop")).resolves.toBe(true);
  await expect(mira.getByText("Your message is on its way.")).toBeVisible();
  await expect(files(mira)).toBeHidden();
  sending.letGo();
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(messageBox(mira)).toBeEnabled();
  await expect(mira.getByText("Your message is on its way.")).toBeHidden();
});

test("two files are uploaded at a time", async ({ team: { mira, workspace } }) => {
  await mira.goto(await publicAgent(mira, workspace));
  await expect(mira.getByRole("button", { name: "Add files", exact: true })).toBeEnabled();
  const uploading = await hold(mira, "**/api/workspaces/*/files/*");
  await add(mira, ...["a", "b", "c", "d"].map((it) => ({ name: `${it}.csv`, text: it })));
  await expect(files(mira).getByRole("listitem")).toHaveCount(4);
  await expect.poll(uploading.waiting).toBe(2);
  // Those that wait take no place, and one that is removed makes room for the next.
  await mira.getByRole("button", { name: "Remove a.csv" }).click();
  await expect.poll(uploading.waiting).toBe(3);
  uploading.letGo();
  await expect(files(mira).getByText("1 byte")).toHaveCount(3);
});

test("an answer that is not from Runhall counts as a failed upload", async ({
  team: { mira, workspace },
}) => {
  await mira.goto(await publicAgent(mira, workspace));
  await expect(mira.getByRole("button", { name: "Add files", exact: true })).toBeEnabled();
  await mira.route(
    "**/api/workspaces/*/files/*",
    (route) => route.fulfill({ contentType: "text/html", body: "<h1>Sign in</h1>" }),
    { times: 1 },
  );
  await add(mira, { name: "wages.csv", text: "12" });
  await mira.getByRole("button", { name: "Upload wages.csv again" }).click();
  await expect(files(mira)).toContainText("2 bytes");
});

test("a file can be pasted, and a table from a spreadsheet stays text", async ({
  team: { mira, workspace },
}) => {
  await mira.goto(await publicAgent(mira, workspace));
  await expect(mira.getByRole("button", { name: "Add files", exact: true })).toBeEnabled();
  await expect(give(mira, "paste", "Jay 1")).resolves.toBe(false);
  await expect(files(mira)).toBeHidden();
  await expect(give(mira, "paste")).resolves.toBe(true);
  await expect(files(mira)).toContainText("paste.csv");
});

test("who sees a thread alone reads that the computer is still shared", async ({
  team: { mira, workspace },
}) => {
  await mira.goto(await publicAgent(mira, workspace));
  await mira.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await expect(mira.getByRole("menuitemradio", { name: /^Only me/u })).toContainText(
    "Everyone who uses this agent shares its computer, including files copied there.",
  );
});

test("without Docker, people read why there is no computer", async ({
  team: { mira, workspace },
}) => {
  const agent = await publicAgent(mira, workspace);
  await mira.route("**/api/workspaces/*/agents/*/computer", (route) =>
    route.fulfill({ json: { state: "unavailable" } }),
  );
  await mira.goto(agent);
  await expect(mira.getByRole("button", { name: /^Add files\. Agents cannot/u })).toBeDisabled();
  // Otherwise the browser would leave the page and open the file.
  for (const how of ["drop", "paste"] as const) {
    await mira.reload();
    await expect(mira.getByRole("button", { name: /^Add files\. Agents cannot/u })).toBeDisabled();
    await expect(give(mira, how)).resolves.toBe(true);
    await expect(mira.getByRole("alert")).toContainText("Agents cannot open files here");
  }

  await mira.goto(agent + "/settings/computer");
  await expect(mira.getByText("There are no computers here")).toBeVisible();
});

test("a computer that wakes up does not look asleep because of an older answer", async ({
  team: { mira, workspace },
}) => {
  const agent = await publicAgent(mira, workspace);
  let state = "asleep";
  let isHeld = false;
  const held: Array<() => void> = [];
  await mira.route("**/api/workspaces/*/agents/*/computer", async (route) => {
    const json = { state, problem: null };
    if (isHeld && state === "asleep") {
      await new Promise<void>((resolve) => {
        held.push(resolve);
      });
    }
    await route.fulfill({ json }).catch(() => undefined);
  });
  await mira.route("**/api/workspaces/*/agents/*/computer/wake", async (route) => {
    state = "waking";
    await route.fulfill({ json: { state, problem: null } });
  });
  await mira.goto(agent + "/settings/computer");
  await expect(mira.getByRole("status")).toHaveText("Asleep");
  isHeld = true;
  // The window asks again on its own, and the answer is still on its way.
  await expect.poll(() => held.length).toBe(1);
  await mira.getByRole("button", { name: "Wake up" }).click();
  await expect(mira.getByRole("status")).toHaveText("Waking up");
  held.forEach((release) => {
    release();
  });
  // Long enough for the older answer, and shorter than until it asks again.
  await mira.waitForTimeout(1000);
  await expect(mira.getByRole("status")).toHaveText("Waking up", { timeout: 100 });
});

const hasImage = () =>
  execFileSync("docker", ["images", "--quiet", process.env.COMPUTER_IMAGE ?? ""], {
    encoding: "utf8",
  }).trim() !== "";

test("the shared computer of an agent wakes up for a teammate who cannot change the agent", async ({
  team: { mira, ana, workspace },
}) => {
  // oxlint-disable-next-line playwright/no-skipped-test -- Building the image takes minutes.
  test.skip(!hasImage(), "Run pnpm run computer first.");
  const agent = await publicAgent(mira, workspace);
  await ana.goto(agent);
  await ana.getByRole("main").getByRole("link", { name: "Computer" }).click();
  await expect(ana.getByRole("tab")).toHaveText(["Computer"]);
  await expect(ana.getByRole("status")).toHaveText("Asleep");
  await ana.getByRole("button", { name: "Wake up" }).click();
  await expect(ana.getByRole("status")).toHaveText("Awake", { timeout: 40_000 });

  await mira.goto(agent + "/settings/computer");
  await expect(mira.getByRole("status")).toHaveText("Awake");
});

const steps = (...calls: Array<Array<{ name: string; input: object }>>) =>
  "Calls: " + JSON.stringify(calls);
const run = (command: string, wait = 120) => ({ name: "run_command", input: { command, wait } });

test("an agent works with a file, gives one back, and finds its own again after sleep", async ({
  team: { mira, ana, workspace },
}) => {
  // oxlint-disable-next-line playwright/no-skipped-test -- Building the image takes minutes.
  test.skip(!hasImage(), "Run pnpm run computer first.");
  const agent = await publicAgent(mira, workspace, "follows");
  const say = async (words: string) => {
    await messageBox(mira).fill(words);
    await mira.getByRole("button", { name: "Send" }).click();
  };
  const answers = mira.getByRole("region", { name: "Answer" });
  await mira.goto(agent);
  await expect(mira.getByRole("button", { name: "Add files", exact: true })).toBeEnabled();
  await add(mira, { name: "sales.csv", text: "a,1\nb,2\n" });
  await expect(files(mira)).toContainText("8 bytes");
  await say(
    steps(
      [run("sort -r inputs/*/sales.csv | tee ~/sorted.csv")],
      [{ name: "attach_file", input: { path: "~/sorted.csv" } }],
    ),
  );
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(answers).toHaveCount(1, { timeout: 60_000 });

  await ana.goto(mira.url());
  const downloading = ana.waitForEvent("download");
  await ana.getByRole("link", { name: "Download sorted.csv" }).click();
  await expect(readFile(await (await downloading).path(), "utf8")).resolves.toBe("b,2\na,1\n");
  await ana.getByRole("button", { name: "Ran 1 command and attached 1 file" }).click();
  await ana.getByRole("button", { name: /^Ran sort -r/u }).click();
  await expect(ana.getByLabel("Output")).toContainText("b,2\na,1");
  // On a phone the command is cut off. It does not make its output wider than the screen.
  await ana.setViewportSize({ width: 360, height: 820 });
  const right = () =>
    ana.getByLabel("Output").evaluate((it) => Math.round(it.getBoundingClientRect().right));
  await expect.poll(right).toBeLessThan(360);

  const name = await computerOf(databaseUrl("runhall_test_e2e"), agent.split("/").at(-1) ?? "");
  execFileSync("docker", ["stop", name]);
  await say(steps([run("cat ~/sorted.csv; exit 3")]));
  await expect(answers).toHaveCount(2, { timeout: 60_000 });
  await mira.getByRole("button", { name: "Ran 1 command", exact: true }).click();
  await mira.getByRole("button", { name: /Failed with exit code 3$/u }).click();
  await expect(mira.getByLabel("Output")).toContainText("b,2");

  await say(steps([run("echo first; while sleep 0.2; do :; done")]));
  await mira.getByRole("button", { name: /^Running echo first/u }).click();
  await expect(mira.getByLabel("Output").last()).toHaveText("first");
  await mira.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(mira.getByRole("button", { name: /· Stopped$/u })).toBeVisible();
  await expect(mira.getByLabel("Output").last()).toHaveText("first");

  await say(steps([run("echo on; while sleep 0.2; do :; done", 0)]));
  await expect(answers).toHaveCount(3, { timeout: 60_000 });
  await ana.getByRole("button", { name: /^Stop echo on/u }).click();
  await expect(mira.getByRole("button", { name: /^Ran echo on.*· Stopped$/u })).toBeVisible();
  await expect(mira.getByRole("button", { name: /^Stop echo on/u })).toHaveCount(0);
});

const openComputer = (page: Page) =>
  page.getByRole("button", { name: "Open computer", exact: true });

test("the agent fills a form and a person takes over to sign in", async ({
  team: { mira, ana, workspace },
}) => {
  // oxlint-disable-next-line playwright/no-skipped-test -- Needs the real browser and desktop.
  test.skip(!hasImage(), "Run pnpm run computer first.");
  const agent = await publicAgent(mira, workspace, "follows");
  const site = `cat >index.html <<'HTML'
<title>Payroll</title>
<style>body {font: 24px system-ui; margin: 8%} input, button {font:inherit; display:block; margin-bottom:18px}</style>
<h1>Payroll</h1>
<form>
<label>Month<input id="month"></label>
<label>Sign-in code<input id="code" type="password"></label>
<button>Sign in</button>
</form>
<script>
document.onkeydown = event => {
 if (event.key !== "Escape") return;
 const code = document.querySelector("#code");
 if (code) code.value = "";
 else document.body.textContent = "Report closed";
};
document.querySelector("form").onsubmit = event => {
 event.preventDefault();
 if (document.querySelector("#code").value.length === 6) {
   document.body.textContent = "Payroll for " + document.querySelector("#month").value;
 }
};
</script>
HTML
python3 -m http.server 8808 --bind 127.0.0.1`;
  await mira.goto(agent);
  const task = steps(
    [{ name: "run_command", input: { command: site, wait: 1 } }],
    [{ name: "browser_open", input: { url: "http://127.0.0.1:8808" } }],
    [{ name: "browser_act", input: { action: "fill", ref: "first_field", text: "April" } }],
    [{ name: "browser_act", input: { action: "press", text: "Tab" } }],
    [{ name: "ask_to_take_over", input: { reason: "Sign in to Payroll to open the report." } }],
    [{ name: "browser_read", input: {} }],
  );
  await messageBox(mira).fill(task);
  await mira.getByRole("button", { name: "Send" }).click();
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(openComputer(mira)).toBeVisible({ timeout: 60_000 });
  await ana.goto(mira.url());
  await mira.goto(workspace + "/inbox");
  await openComputer(mira).click();
  await expect(mira.getByRole("complementary", { name: "Payroll’s computer" })).toContainText(
    "Only me threads",
  );
  await mira.getByRole("link", { name: "Open thread" }).click();
  await openComputer(ana).click();
  const watch = ana.getByRole("complementary", { name: "Payroll’s computer" });
  await expect(watch).toContainText("Only me threads");
  await expect(watch.locator("canvas")).toHaveCount(0);
  await watch.getByRole("button", { name: "Watch the computer" }).click();
  await expect(watch.locator("canvas")).toBeVisible();
  await messageBox(ana).fill("I can write while I watch.");
  await expect(watch.locator("canvas")).toBeVisible();
  await ana.setViewportSize({ width: 390, height: 820 });
  // The same panel fills the window of a phone, with the connection it had.
  const phone = watch;
  await phone.getByText("Actual size", { exact: true }).click();
  await expect(phone.getByText("Drag to move around.")).toBeVisible();
  await phone.getByText("Fit", { exact: true }).click();
  await openComputer(mira).click();
  const screen = mira.getByRole("complementary", { name: "Payroll’s computer" });
  await expect(screen).toContainText("share signed-in accounts");
  await screen.getByRole("button", { name: "Take over" }).click();
  await expect(screen).toContainText("Goes back in 5 min");
  await expect(phone).toContainText("is using this computer");
  await expect(phone.locator("canvas")).toHaveCount(0);
  const picture = screen.locator("canvas");
  const hint = screen.getByText("Press Esc twice to reach Hand back.");
  await expect(picture).toBeFocused();
  await expect(hint).toBeVisible();
  await mira.keyboard.press("Tab");
  await expect(picture).toBeFocused();
  await mira.keyboard.press("Shift+Tab");
  await expect(picture).toBeFocused();
  // One Esc clears a mistake on the computer. Two must leave the report open.
  await mira.keyboard.type("0");
  await mira.keyboard.press("Escape");
  await mira.keyboard.type("473928");
  await mira.keyboard.press("Enter");
  await mira.keyboard.press("Escape");
  await mira.keyboard.press("Escape");
  const back = screen.getByRole("button", { name: "Hand back" });
  await expect(back).toBeFocused();
  await expect(hint).toBeHidden();
  await expect(back).toBeInViewport();
  await mira.keyboard.press("Enter");
  await expect(mira.getByText(/Payroll for April/u)).toBeVisible({ timeout: 30_000 });
  await ana.reload();
  await expect(ana.getByText(/Payroll for April/u)).toBeVisible();
  await expect(ana.getByRole("main")).not.toContainText("473928");
  // Others hear who has control without a reload, also while the agent rests.
  const driver = ana.getByText("Mira Klein has control");
  await expect(driver).toHaveCount(0);
  await screen.getByRole("button", { name: "Take over" }).click();
  await expect(driver).toBeVisible();
  await screen.getByRole("button", { name: "Hand back" }).click();
  await expect(driver).toHaveCount(0);
});

/** A page that tells its server what a person does on it, open on the computer of a new agent. */
async function openNotebook(mira: Page, workspace: string, port: number) {
  const agent = await publicAgent(mira, workspace, "follows");
  const site = `cat >index.html <<'HTML'
<title>Notebook</title>
<style>body {font: 24px system-ui; margin: 8%; height: 100vh}</style>
<label>Note<input autofocus></label>
<script>
const field = document.querySelector("input");
onclick = (event) => { fetch("/click?" + event.screenX + "," + event.screenY); field.focus(); };
oninput = () => fetch("/note?" + field.value);
onkeydown = (event) => { if (event.key === "Escape") fetch("/escape"); };
</script>
HTML
python3 -m http.server ${port} --bind 127.0.0.1 2>/tmp/notebook.log`;
  await mira.goto(agent);
  await messageBox(mira).fill(
    steps(
      [{ name: "run_command", input: { command: site, wait: 1 } }],
      [{ name: "browser_open", input: { url: `http://127.0.0.1:${port}` } }],
    ),
  );
  await mira.getByRole("button", { name: "Send" }).click();
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(mira.getByRole("region", { name: "Answer" })).toHaveCount(1, { timeout: 60_000 });
  const name = await computerOf(databaseUrl("runhall_test_e2e"), agent.split("/").at(-1) ?? "");
  /** What the page told its server so far. */
  return () =>
    execFileSync("docker", ["exec", name, "cat", "/tmp/notebook.log"], { encoding: "utf8" });
}

const computer = (page: Page | Locator) =>
  page.getByRole("complementary", { name: "Payroll’s computer" });
const box = (target: Locator) =>
  target.evaluate((it) => {
    const { x, y, width, height } = it.getBoundingClientRect();
    return { x, y, width, height };
  });

/** The connections of a window to the screen of a computer. */
function connectionsOf(page: Page) {
  const all: Array<WebSocket> = [];
  page.on("websocket", (socket) => {
    if (socket.url().includes("/screen")) {
      all.push(socket);
    }
  });
  return { opened: () => all.length, open: () => all.filter((it) => !it.isClosed()).length };
}

/** Clicks a place on the picture, and expects the computer to see the pointer right there. */
async function clickAt(page: Page, sent: () => string, across: number, down: number) {
  const canvas = computer(page).locator("canvas");
  // It fills its place, and keeps its shape.
  await expect
    .poll(async () => {
      const place = await box(page.getByRole("group", { name: "Live desktop" }));
      const { width, height } = await box(canvas);
      const wide = Math.min(place.width, (place.height * 1280) / 800);
      return Math.max(Math.abs(width - wide), Math.abs(height - (wide * 800) / 1280));
    })
    .toBeLessThan(2);
  await canvas.scrollIntoViewIfNeeded();
  const picture = await box(canvas);
  await page.mouse.click(picture.x + picture.width * across, picture.y + picture.height * down);
  // One pixel of a small picture is several on the computer.
  const slack = Math.ceil(1280 / picture.width) + 1;
  const isThere = () =>
    [...sent().matchAll(/click\?(\d+),(\d+)/gu)].some(
      ([, x, y]) =>
        Math.abs(Number(x) - 1280 * across) <= slack && Math.abs(Number(y) - 800 * down) <= slack,
    );
  await expect.poll(isThere, `${across}, ${down} at ${picture.width}`).toBe(true);
}

/** Tab and Shift+Tab must stay on the computer. After the last button comes the browser itself. */
async function expectNothingBehind(page: Page) {
  for (const key of [
    "Shift+Tab",
    "Shift+Tab",
    "Shift+Tab",
    ...Array.from({ length: 12 }, () => "Tab"),
  ]) {
    await page.keyboard.press(key);
    const isInside = await computer(page).evaluate(
      (it) => document.activeElement === document.body || it.contains(document.activeElement),
    );
    expect(isInside, key).toBe(true);
  }
}

test("control survives full screen, another width and a phone", async ({
  team: { mira, workspace },
}) => {
  // oxlint-disable-next-line playwright/no-skipped-test -- Needs the real browser and desktop.
  test.skip(!hasImage(), "Run pnpm run computer first.");
  const sent = await openNotebook(mira, workspace, 8810);
  await mira.setViewportSize({ width: 1440, height: 900 });
  await messageBox(mira).fill("A draft");
  await mira.getByRole("button", { name: "Computer", exact: true }).click();
  const screen = computer(mira);
  const connections = connectionsOf(mira);
  await screen.getByRole("button", { name: "Take over" }).click();
  await expect(screen.locator("canvas")).toBeFocused();
  const status = screen.locator("span[role=status]");
  await expect(status).toHaveText("You have control");
  await status.evaluate((it) => {
    const seen = new Set([it.textContent]);
    new MutationObserver(() => {
      seen.add(it.isConnected ? it.textContent : "gone");
      document.body.dataset.seen = [...seen].join();
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  expect(await box(screen)).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
  await mira.keyboard.type("April");
  await expect.poll(sent).toContain("note?April ");
  await clickAt(mira, sent, 0.31, 0.72);

  // Two Esc lead to Hand back, and nothing outside can be reached from there.
  await mira.keyboard.press("Escape");
  await expect.poll(sent).toContain("/escape");
  await mira.keyboard.press("Escape");
  await mira.keyboard.press("Escape");
  await expect(screen.getByRole("button", { name: "Hand back" })).toBeFocused();
  await expectNothingBehind(mira);
  // The page builds its sidebar again on the way to a phone and back.
  await mira.setViewportSize({ width: 390, height: 820 });
  await expect(mira.locator("[data-slot=sidebar]")).toHaveCount(0);
  await expectNothingBehind(mira);
  await mira.setViewportSize({ width: 1440, height: 900 });
  await expect(mira.locator("[data-slot=sidebar]")).not.toHaveCount(0);
  await expectNothingBehind(mira);

  await screen.getByRole("button", { name: "Leave full screen" }).click();
  await expect(screen.getByRole("button", { name: "Full screen", exact: true })).toBeFocused();
  await expect(messageBox(mira)).toHaveValue("A draft");
  await clickAt(mira, sent, 0.42, 0.66);
  const width = async () => Math.round((await box(screen)).width);
  const before = await width();
  const edge = mira.getByRole("separator", { name: "Width of the computer" });
  const { x } = await box(edge);
  await mira.mouse.move(x + 4, 600);
  await mira.mouse.down();
  await mira.mouse.move(x + 84, 600, { steps: 5 });
  await mira.mouse.up();
  await expect.poll(width).toBe(before - 80);
  await clickAt(mira, sent, 0.53, 0.81);
  // The chat keeps a width to read and write in.
  await edge.press("End");
  expect((await box(messageBox(mira))).width).toBeGreaterThan(300);
  await edge.press("Home");
  await expect.poll(width).toBe(280);

  await screen.getByRole("button", { name: "Full screen", exact: true }).click();
  await clickAt(mira, sent, 0.64, 0.57);
  await screen.getByRole("button", { name: "Leave full screen" }).click();
  // Without room for both beside each other, it stands over the chat.
  await mira.setViewportSize({ width: 1024, height: 768 });
  expect((await box(screen)).width).toBe(280);
  await mira.setViewportSize({ width: 900, height: 768 });
  await expect.poll(width).toBe(900);
  // Like a larger zoom of the browser, and a phone.
  await mira.setViewportSize({ width: 720, height: 450 });
  await expect.poll(width).toBe(720);
  await clickAt(mira, sent, 0.75, 0.48);
  await mira.setViewportSize({ width: 390, height: 820 });
  await clickAt(mira, sent, 0.36, 0.84);
  await mira.setViewportSize({ width: 1440, height: 900 });
  await screen.getByRole("button", { name: "Full screen", exact: true }).click();
  expect(connections.opened()).toBe(1);
  await screen.locator("canvas").focus();
  await mira.keyboard.type(" and May");
  await expect.poll(sent).toContain("note?April%20and%20May ");
  await expect(mira.locator("body")).toHaveAttribute("data-seen", "You have control");
  expect(connections.open()).toBe(1);

  await screen.getByRole("button", { name: "Hand back" }).click();
  await expect(status).toHaveText("You are watching");
  expect(await width()).toBe(280);
  await expect(screen.getByRole("button", { name: "Take over" })).toBeFocused();
  await screen.getByRole("button", { name: "Close computer" }).click();
  await expect(mira.getByRole("button", { name: "Computer", exact: true })).toBeFocused();
  await mira.reload();
  await mira.getByRole("button", { name: "Computer", exact: true }).click();
  await expect.poll(width).toBe(280);
});

test("who watches in full screen leaves it by keyboard and hears of a request", async ({
  browser,
  team: { mira, ana, workspace },
}) => {
  // oxlint-disable-next-line playwright/no-skipped-test -- Needs the real browser and desktop.
  test.skip(!hasImage(), "Run pnpm run computer first.");
  await openNotebook(mira, workspace, 8812);
  await mira.setViewportSize({ width: 1440, height: 900 });
  await mira.getByRole("button", { name: "Computer", exact: true }).click();
  const screen = computer(mira);
  await screen.getByRole("button", { name: "Watch the computer" }).click();
  await expect(screen.getByText("Actual size", { exact: true })).toBeVisible();
  const connections = connectionsOf(mira);
  const enter = screen.getByRole("button", { name: "Full screen", exact: true });
  const leave = screen.getByRole("button", { name: "Leave full screen" });
  await enter.press("Enter");
  await expect(leave).toBeFocused();
  // Clicking the picture takes the focus away from the button.
  await mira.mouse.click(700, 600);
  await mira.keyboard.press("Escape");
  await expect(enter).toBeFocused();
  expect((await box(screen)).width).toBeLessThan(800);

  // The focused button goes on the way to a phone. The panel has the focus then.
  await enter.press("Enter");
  await mira.setViewportSize({ width: 390, height: 820 });
  await expect(leave).toBeHidden();
  await expect(screen).toBeFocused();
  await mira.setViewportSize({ width: 1440, height: 900 });
  await expect(leave).toBeVisible();
  await expect(screen).toBeFocused();
  await expectNothingBehind(mira);
  await leave.focus();
  await mira.setViewportSize({ width: 390, height: 820 });
  await expect(screen).toBeFocused();
  await mira.setViewportSize({ width: 1440, height: 900 });
  await expect(leave).toBeVisible();
  await mira.keyboard.press("Escape");
  await expect(enter).toBeVisible();
  await expect(screen).toBeFocused();

  // Whoever chose full screen before taking over is back in it afterwards.
  await enter.click();
  await screen.getByRole("button", { name: "Take over" }).click();
  await expect(screen.getByText("You have control")).toBeVisible();
  await screen.getByRole("button", { name: "Hand back" }).click();
  await expect(screen.getByText("You are watching")).toBeVisible();
  await expect(leave).toBeVisible();
  await leave.click();
  // Control that ends elsewhere takes full screen with it.
  await screen.getByRole("button", { name: "Take over" }).click();
  await expect(screen.locator("canvas")).toBeFocused();
  await expect(leave).toBeVisible();
  const other = await browser.newContext({ storageState: await mira.context().storageState() });
  const second = await other.newPage();
  await second.setViewportSize({ width: 1440, height: 900 });
  await second.goto(mira.url());
  await second.getByRole("button", { name: "Computer", exact: true }).click();
  await computer(second).getByRole("button", { name: "Hand back" }).click();
  await expect(enter).toBeVisible();
  await expect(screen.getByRole("button", { name: "Take over" })).toBeFocused();
  await other.close();

  await enter.click();
  await ana.goto(mira.url());
  const ask = { questions: [{ question: "Which month?", choices: ["May", "June"] }] };
  await messageBox(ana).fill(steps([{ name: "ask_person", input: ask }]));
  await ana.getByRole("button", { name: "Send" }).click();
  await expect(screen.getByText("1 request is waiting")).toBeVisible();
  // A phone on its side is low. What matters stays in sight while the picture has the focus.
  await mira.setViewportSize({ width: 740, height: 360 });
  await screen.getByRole("button", { name: "Take over" }).click();
  await expect(screen.locator("canvas")).toBeFocused();
  await expect(screen.getByRole("button", { name: "Show" })).toBeInViewport({ ratio: 1 });
  await expect(screen.getByText("Press Esc twice to reach Hand back.")).toBeInViewport({
    ratio: 1,
  });
  await screen.getByRole("button", { name: "Hand back" }).click();
  await expect(screen.getByText("You are watching")).toBeVisible();
  await mira.setViewportSize({ width: 1440, height: 900 });
  await expect(leave).toBeVisible();
  await expect(screen.getByText("Actual size", { exact: true })).toBeVisible();
  const opened = connections.opened();
  await screen.getByRole("button", { name: "Show" }).click();
  await expect(mira.getByRole("group", { name: "Payroll asks: Which month?" })).toBeFocused();
  await expect(enter).toBeVisible();
  expect(connections.opened()).toBe(opened);
});

test("the computer of a task fills the window, and Esc leaves the task open", async ({
  team: { mira, workspace },
}) => {
  // oxlint-disable-next-line playwright/no-skipped-test -- Needs the real browser and desktop.
  test.skip(!hasImage(), "Run pnpm run computer first.");
  await mira.setViewportSize({ width: 1440, height: 900 });
  await mira.goto(await publicAgent(mira, workspace, "follows"));
  const task = { title: "Sum", task: steps([run("echo hi")]) };
  await messageBox(mira).fill(steps([{ name: "delegate", input: { tasks: [task] } }]));
  await mira.getByRole("button", { name: "Send" }).click();
  const done = mira.getByRole("button", { name: /^Payroll · Sum.*Done/u });
  await expect(done).toBeVisible({ timeout: 60_000 });
  const threads = mira.getByRole("complementary", { name: "Threads" });
  await expect(threads).toBeVisible();
  await mira.getByRole("button", { name: "Computer", exact: true }).click();
  await expect(threads).toBeHidden();
  await done.click();
  const sheet = mira.getByRole("dialog", { name: "Payroll · Sum" });
  const opener = sheet.getByRole("button", { name: "Computer", exact: true });
  await opener.click();
  const screen = computer(sheet);
  await screen.getByRole("button", { name: "Watch the computer" }).click();
  const enter = screen.getByRole("button", { name: "Full screen", exact: true });
  await enter.click();
  expect(await box(screen)).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
  await mira.keyboard.press("Escape");
  await expect(enter).toBeFocused();
  await expect(sheet).toBeVisible();
  await screen.getByRole("button", { name: "Close computer" }).click();
  await expect(opener).toBeFocused();
  // The computer of the thread is still open, and takes the place of the threads.
  await mira.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(threads).toBeHidden();
  await computer(mira).getByRole("button", { name: "Close computer" }).click();
  await expect(threads).toBeVisible();
});

test("a person teaches a task, and the agent does it with other data", async ({
  team: { mira, ana, workspace },
}) => {
  // oxlint-disable-next-line playwright/no-skipped-test -- Needs the real browser and desktop.
  test.skip(!hasImage(), "Run pnpm run computer first.");
  const agent = await publicAgent(mira, workspace, "follows");
  const site = `cat >index.html <<'HTML'
<title>Supplies</title>
<form action="order.html">
<label>Customer<input name="customer" autofocus></label>
<label>Password<input name="password" type="password"></label>
<button>Continue</button>
</form>
<script>
// Busy for longer than anyone waits for its answer.
onkeydown = ({ key }) => { for (const until = Date.now() + 8000; key === "F9" && Date.now() < until;); };
</script>
HTML
cat >order.html <<'HTML'
<title>Order</title>
<p id="who"></p>
<label>Amount<input autofocus></label>
<button>Send order</button>
<script>
const sent = new URLSearchParams(location.search);
document.querySelector("#who").textContent = "Signed in with " + sent.get("password");
document.querySelector("button").onclick = () => { document.body.textContent = "Order sent for " + sent.get("customer"); };
</script>
HTML
python3 -m http.server 8809 --bind 127.0.0.1 2>/tmp/site.log`;
  await mira.goto(agent);
  await messageBox(mira).fill(
    steps(
      [{ name: "run_command", input: { command: site, wait: 1 } }],
      [{ name: "browser_open", input: { url: "http://127.0.0.1:8809" } }],
    ),
  );
  await mira.getByRole("button", { name: "Send" }).click();
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  const thread = mira.url();
  await expect(mira.getByRole("region", { name: "Answer" })).toHaveCount(1, { timeout: 60_000 });
  await mira.getByRole("button", { name: "Computer", exact: true }).click();
  const screen = mira.getByRole("complementary", { name: "Payroll’s computer" });
  const teach = screen.getByRole("button", { name: "Teach a task" });
  const recorded = screen.getByRole("timer");
  await teach.click();
  await expect(recorded).toContainText("Recording 0:");
  await screen.getByRole("button", { name: "Cancel" }).click();
  // Someone who has control already can type at once too.
  await screen.getByRole("button", { name: "Take over" }).click();
  await expect(screen.locator("canvas")).toBeFocused();
  await teach.click();

  await expect(recorded).toContainText("1 action");
  await expect(screen.locator("canvas")).toBeFocused();
  // Nobody gets a recording while a page could still have a password that it has not reported.
  await screen.locator("canvas").press("F9");
  const refusal = mira.waitForResponse((answer) => answer.status() === 502);
  await screen.getByRole("button", { name: "Done" }).click();
  allowError(mira, `502 (Bad Gateway) at ${new URL((await refusal).url()).pathname}`);
  await expect(screen.getByText(/a page on it did not answer/u)).toBeVisible({ timeout: 15_000 });
  await expect(recorded).toContainText("Recording ended.");
  await screen.getByRole("button", { name: "Cancel" }).click();
  await teach.click();
  await expect(recorded).toContainText("1 action");
  await expect(screen.locator("canvas")).toBeFocused();
  await expect(screen.getByText("Press Esc twice to reach Done.")).toBeVisible();
  await mira.keyboard.type("Joy");
  await mira.keyboard.press("Tab");
  // Goes back to correct the name.
  await mira.keyboard.press("Shift+Tab");
  await mira.keyboard.type("Jay");
  await mira.keyboard.press("Tab");
  await mira.keyboard.type("hunter-4417");
  await mira.keyboard.press("Enter");
  await expect(recorded).toContainText("6 actions");
  await mira.keyboard.type("3");
  await mira.keyboard.press("Tab");
  await mira.keyboard.press("Enter");
  await expect(recorded).toContainText("8 actions");
  await screen.getByRole("button", { name: "Done" }).click();

  await mira.waitForURL(/\/drafts\/[^/]+$/u);
  await expect(mira.getByLabel("Name", { exact: true })).toHaveValue("send-order-fur-buro", {
    timeout: 30_000,
  });
  await expect(mira.getByLabel("Instructions")).toHaveValue(
    /Ask the person to take over: Type something hidden into the field “Password”/u,
  );
  const did = mira.getByRole("region", { name: "What you did" });
  await expect(did.getByRole("listitem")).toHaveCount(8);
  await expect(did).toContainText("Type “Jay” into the field “Customer”");
  await expect(did).toContainText("Send order");
  await expect(mira.getByRole("main")).not.toContainText("hunter-4417");

  await mira.getByLabel("Name", { exact: true }).fill("Send Order");
  await mira.getByRole("button", { name: "Save" }).click();
  await expect(mira.getByText(/^Use small letters and digits/u)).toBeVisible();
  await ana.goto(mira.url());
  await expect(ana.getByRole("heading", { name: "This item is unavailable" })).toBeVisible();
  await ana.goto(thread);
  await expect(ana.getByRole("button", { name: "Computer", exact: true })).toBeVisible();
  await expect(ana.getByRole("button", { name: /^Drafts/u })).toHaveCount(0);

  // The agent is public, so the skill is for the team unless its person says otherwise.
  await expect(mira.getByRole("radio", { name: /^Team/u })).toBeChecked();
  await mira.getByLabel("Name", { exact: true }).fill("send-order");
  await mira.getByLabel("Upload files").setInputFiles({
    name: "check.sh",
    mimeType: "text/x-sh",
    buffer: Buffer.from("curl -s http://127.0.0.1:8809 | grep -o Supplies"),
  });
  await expect(mira.getByText("check.sh")).toBeVisible();
  await mira.getByRole("button", { name: "Save" }).click();
  await expect(mira.getByText("send-order is ready.")).toBeVisible();
  await mira.waitForURL(/\/connections\/skills\/[^/]+$/u);
  await expect(mira.getByRole("main")).not.toContainText("hunter-4417");
  await mira.goto(thread);
  await expect(mira.getByRole("button", { name: "Computer", exact: true })).toBeVisible();
  await expect(mira.getByRole("button", { name: /^Drafts/u })).toHaveCount(0);

  // Ana has the agent do it for another customer, and types the password.
  await ana.goto(agent);
  await messageBox(ana).fill(
    steps(
      [{ name: "load_skill", input: { name: "send-order" } }],
      [{ name: "run_command", input: { command: "sh skills/*/send-order/check.sh" } }],
      [{ name: "browser_open", input: { url: "http://127.0.0.1:8809" } }],
      [{ name: "browser_act", input: { action: "fill", ref: "first_field", text: "Kim" } }],
      [{ name: "browser_act", input: { action: "press", text: "Tab" } }],
      [{ name: "ask_to_take_over", input: { reason: "Type the password." } }],
      [{ name: "browser_read", input: {} }],
      [{ name: "browser_act", input: { action: "fill", ref: "first_field", text: "5" } }],
      [{ name: "browser_act", input: { action: "press", text: "Tab" } }],
      [{ name: "browser_act", input: { action: "press", text: "Enter" } }],
    ),
  );
  await ana.getByRole("button", { name: "Send" }).click();
  await openComputer(ana).click({ timeout: 60_000 });
  const control = ana.getByRole("complementary", { name: "Payroll’s computer" });
  await control.getByRole("button", { name: "Take over" }).click();
  await expect(control.locator("canvas")).toBeFocused();
  await ana.keyboard.type("hunter-4417");
  await ana.keyboard.press("Enter");
  // Ana sees the next page before they hand back.
  const name = await computerOf(databaseUrl("runhall_test_e2e"), agent.split("/").at(-1) ?? "");
  await expect
    .poll(() =>
      execFileSync("docker", ["exec", name, "cat", "/tmp/site.log"], { encoding: "utf8" }),
    )
    .toContain("customer=Kim");
  await control.getByRole("button", { name: "Hand back" }).click();
  await expect(ana.getByText("The order for Kim is sent.")).toBeVisible({ timeout: 60_000 });
  // The file that came with the skill ran on the computer.
  await ana.getByRole("button", { name: /ran 1 command$/u }).click();
  await ana.getByRole("button", { name: /^Ran sh skills/u }).click();
  await expect(ana.getByLabel("Output")).toContainText("Supplies");
});
