import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { databaseUrl } from "../scripts/fresh-database.mjs";
import { computerOf } from "../scripts/remove-computers.mjs";
import { callApi, pickModel, test, workspaceIn } from "./person.ts";

/** An agent that everyone in the workspace uses together. Returns the path of its page. */
async function publicAgent(owner: Page, workspace: string, model = "works") {
  await pickModel(owner, workspace, model);
  const workspaceId = workspaceIn(workspace);
  const { default: chosen } = await callApi(owner, endpoints.modelChoices, { workspaceId }, null);
  const target = { workspaceId, agentId: crypto.randomUUID() };
  await callApi(owner, endpoints.createAgent, target, {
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
  await mira.getByLabel("Message").fill("Check these");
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
  await ana.getByLabel("Message").fill("Take this one");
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
  await mira.getByLabel("Message").fill("Check this");
  await mira.getByRole("button", { name: "Send" }).click();
  await expect(mira.getByText("A file was not uploaded.")).toBeVisible();
  await expect(mira.getByLabel("Message")).toHaveValue("Check this");
  await mira.getByRole("button", { name: "Upload wages.csv again" }).click();
  await expect(files(mira)).toContainText("2 bytes");

  await mira.route("**/api/workspaces/*/conversations/*", (route) => route.abort(), { times: 1 });
  await mira.getByRole("button", { name: "Send" }).click();
  await expect(mira.getByLabel("Message")).toHaveValue("Check this");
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
  await mira.getByLabel("Message").press("Enter");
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
  await mira.getByLabel("Message").fill("Check this");
  await mira.getByRole("button", { name: "Send" }).click();
  await expect.poll(sending.waiting).toBe(1);
  await expect(mira.getByLabel("Message")).toBeDisabled();
  await expect(mira.getByRole("button", { name: "Add files", exact: true })).toBeDisabled();
  await expect(give(mira, "drop")).resolves.toBe(true);
  await expect(mira.getByText("Your message is on its way.")).toBeVisible();
  await expect(files(mira)).toBeHidden();
  sending.letGo();
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(mira.getByLabel("Message")).toBeEnabled();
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

  await mira.goto(workspace + "/brain/ask");
  await expect(give(mira, "drop")).resolves.toBe(true);
  await expect(mira.getByRole("alert")).toContainText("Ask cannot open files.");
  await mira.goto(agent + "/settings/computer");
  await expect(mira.getByText("There are no computers here")).toBeVisible();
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
    await mira.getByLabel("Message").fill(words);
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
  await mira.getByLabel("Message").fill(task);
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
  await ana.getByLabel("Message").fill("I can write while I watch.");
  await expect(watch.locator("canvas")).toBeVisible();
  await ana.setViewportSize({ width: 390, height: 820 });
  const phone = ana.getByRole("dialog", { name: "Payroll’s computer" });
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
  await mira
    .getByLabel("Message")
    .fill(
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
  await ana
    .getByLabel("Message")
    .fill(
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
