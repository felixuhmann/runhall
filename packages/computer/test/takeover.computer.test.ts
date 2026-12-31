import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, vi } from "vite-plus/test";
import { problem, recording, status } from "../src/contract.ts";
import { KEYS, place, placesIn, refOf, test } from "./harness.ts";
import type { Computer } from "./harness.ts";

const SITE = "http://127.0.0.1:8000";

async function open(computer: Computer, path: string) {
  const answer = await computer.usePage("a", { action: "open", url: SITE + path });
  return placesIn("text" in answer ? answer.text : "");
}

async function withPage(computer: Computer, path: string) {
  await computer.startSite();
  return { computer, places: await open(computer, path) };
}

const textOf = async (computer: Computer) => {
  const answer = await computer.usePage("a", { action: "read", after: 0 });
  return "text" in answer ? answer.text : answer.message;
};

const problemOf = async (response: Response) => problem.parse(await response.json());

const actionsOf = async (response: Response) => recording.parse(await response.json());

/** What the status says about the last recording, also while it runs. */
const recordingIn = async (computer: Computer) =>
  status.parse(await (await computer.call("GET", "/status")).json()).recording;

/** Ends it if it still runs, and returns what it has. */
const stopRecording = (computer: Computer, id: string) =>
  computer.call("POST", `/recordings/${id}/stop?person=mira&thread=a`);

/** Waits until the page in the browser has what was sent to it. Its keys and clicks can come late. */
const pageGot = (computer: Computer, words: string) =>
  vi.waitFor(
    async () => expect((await computer.run("curl -s localhost:8000/got")).output).toBe(words),
    { timeout: 20_000, interval: 100 },
  );

const answered = async (answer: Promise<Response>) => {
  const { status } = await answer;
  return { status, at: performance.now() };
};

describe.concurrent("takeover", () => {
  test("keys and clicks of someone who only watches are dropped", async ({ createComputer }) => {
    const { computer, places } = await withPage(await createComputer(), "/form");
    const mira = await computer.connect("mira");
    expect(mira.size()).toEqual({ width: 1280, height: 800 });
    await mira.click(place(places, "customer"));
    await mira.write("abc");
    await mira.click(place(places, "save"));
    const untouched = await textOf(computer);
    expect(untouched).toContain("Nothing yet");
    expect(untouched).not.toContain("abc");

    await computer.takeOver("mira", "a");
    await mira.click(place(places, "customer"));
    await mira.write("abc");
    await mira.click(place(places, "save"));
    await computer.handBack("mira");
    expect(await textOf(computer)).toContain("Saved abc");

    await mira.click(place(places, "customer"));
    await mira.write("def");
    await mira.click(place(places, "save"));
    expect(await textOf(computer)).toContain("Saved abc");
  });

  test("a watch-only connection stays out even if its person drives elsewhere", async ({
    createComputer,
  }) => {
    const { computer } = await withPage(await createComputer(), "/form");
    await expect(computer.connect("mira", "watch", "https://example.test")).rejects.toThrow("401");
    const watcher = await computer.connect("mira", "watch");
    expect(await watcher.picture()).toEqual(
      Buffer.from([0, 0, 0, 1, 0, 0, 0, 0, 0, 8, 0, 8, 0, 0, 0, 0]),
    );
    await computer.takeOver("mira");
    await expect(computer.connect("mira", "watch")).rejects.toThrow("409");
    await watcher.closed;
    await computer.handBack("mira");
  });

  test("when two people take over at once, the other hears who won", async ({ createComputer }) => {
    const { computer } = await withPage(await createComputer(), "/form");
    const [mira, jay] = await Promise.all([computer.takeOver("mira"), computer.takeOver("jay")]);
    const [winner, loser, name] = mira.ok
      ? ([mira, jay, "mira"] as const)
      : ([jay, mira, "jay"] as const);
    expect(winner.status).toBe(200);
    expect(loser.status).toBe(409);
    expect(await problemOf(loser)).toMatchObject({
      reason: "busy",
      message: expect.stringContaining(name),
    });
  });

  test.for([false, true])(
    "a form submitted just before hand-back has reached the next page on the first read (recording %s)",
    async (recording, { createComputer }) => {
      const { computer } = await withPage(await createComputer(), "/order");
      const mira = await computer.connect("mira");
      await computer.takeOver("mira", "a");
      if (recording) {
        expect((await computer.call("PUT", "/recordings/one?person=mira&thread=a")).ok).toBe(true);
      }
      await mira.write("paper");
      const start = performance.now();
      const [, back] = await Promise.all([mira.pressKey(KEYS.enter), computer.handBack("mira")]);
      expect(back.status).toBe(200);
      // The response takes 1.5 seconds and its deferred script another half second.
      expect(performance.now() - start).toBeGreaterThanOrEqual(1900);
      expect(await textOf(computer)).toContain("Order received for paper");
      expect((await computer.run("curl -s localhost:8000/orders")).output).toBe("1");
    },
  );

  test("hand-back waits only eight seconds for a form that never answers", async ({
    createComputer,
  }) => {
    const { computer } = await withPage(await createComputer(), "/order");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await mira.write("hang");
    const start = performance.now();
    const [, back] = await Promise.all([
      mira.pressKey(KEYS.enter),
      computer.send("DELETE", "/driver?person=mira", null, AbortSignal.timeout(11_000)),
    ]);
    expect(back.status).toBe(200);
    expect(performance.now() - start).toBeGreaterThanOrEqual(7500);
    expect((await computer.run("curl -s localhost:8000/orders")).output).toBe("1");
    expect(status.parse(await (await computer.call("GET", "/status")).json()).driver).toBeNull();
  });

  test("a frozen page cannot keep a person from taking over or handing back", async ({
    createComputer,
  }) => {
    const { computer } = await withPage(await createComputer(), "/frozen");
    await computer.usePage("b", { action: "open", url: SITE + "/form" });
    const mira = await computer.connect("mira");
    const pending = computer
      .usePage("a", { action: "press", expect: null, ref: null, key: "a" })
      .catch(() => null);
    await vi.waitFor(
      async () =>
        expect((await computer.run("curl -s localhost:8000/frozen-key")).output).toBe("true"),
      5000,
    );
    const takeover = await computer.send(
      "PUT",
      "/driver",
      { person: "mira", name: "Mira", thread: "b" },
      AbortSignal.timeout(6000),
    );
    expect(takeover.status).toBe(200);
    expect(await pending).toMatchObject({ reason: "taken_over" });
    await mira.write("back");
    expect((await computer.handBack("mira")).status).toBe(200);
    expect(await computer.usePage("b", { action: "read", after: 0 })).toMatchObject({
      text: expect.stringContaining("back"),
    });
    mira.socket.close();
    await mira.closed;
    await computer.goToSleep();
    await computer.sleeps();
  });

  test("a frozen page action ends with a useful failure and closes its tab", async ({
    createComputer,
  }) => {
    const { computer } = await withPage(await createComputer(), "/frozen");
    const press = await computer.send(
      "POST",
      "/threads/a/page",
      { action: "press", expect: null, ref: null, key: "a" },
      AbortSignal.timeout(35_000),
    );
    expect(await problemOf(press)).toMatchObject({
      reason: "failed",
      message: expect.stringContaining("closed"),
    });
    expect(await textOf(computer)).toContain("no open page");
    await computer.goToSleep();
  });

  test("a busy tab tells a reader to try reading again", async ({ createComputer }) => {
    const { computer } = await withPage(await createComputer(), "/form");
    const action = computer.usePage("a", { action: "open", url: SITE + "/slow" }).catch(() => null);
    await sleep(250);
    const busy = await computer.usePage("a", { action: "read", after: 0 });
    expect(busy).toMatchObject({
      reason: "busy",
      message: expect.stringContaining("Read again shortly"),
    });
    await action;
  });

  test("even a slow page finishes before hand-back and sends no text", async ({
    createComputer,
  }) => {
    const { computer } = await withPage(await createComputer(), "/form");
    const pending = computer.usePage("a", { action: "open", url: SITE + "/slow" });
    await sleep(500);
    await computer.takeOver("mira");
    await computer.handBack("mira");
    expect(await pending).toMatchObject({ reason: "taken_over" });
    expect(await textOf(computer)).toContain("Finished");
  });

  test("an unknown or older VNC message ends the connection", async ({ createComputer }) => {
    const { computer } = await withPage(await createComputer(), "/form");
    const mira = await computer.connect("mira");
    mira.socket.send(Buffer.from([99, 0, 0, 0]));
    await mira.closed;
    expect((await computer.call("GET", "/status")).status).toBe(200);
  });

  test("one person drives, agents see nothing and others lose the picture, while commands go on", async ({
    createComputer,
  }) => {
    const { computer } = await withPage(await createComputer(), "/form");
    const jay = await computer.connect("jay");
    expect((await computer.takeOver("mira", "a")).status).toBe(200);
    await jay.closed;
    const { driver } = status.parse(await (await computer.call("GET", "/status")).json());
    expect(driver?.thread).toBe("a");
    const remaining = driver?.remainingMs;
    expect(remaining).toBeGreaterThan(290_000);
    expect(remaining).toBeLessThanOrEqual(300_000);
    await expect(computer.connect("jay")).rejects.toThrow("409");
    expect((await computer.takeOver("jay")).status).toBe(409);
    expect((await computer.handBack("jay")).status).toBe(409);

    const refused = await Promise.all([
      computer.usePage("a", { action: "read", after: 0 }),
      computer.usePage("b", { action: "open", url: SITE }),
      computer.call("GET", "/threads/a/picture").then(problemOf),
      computer.useScreen("run", { action: "look", area: null }).then(problemOf),
    ]);
    expect(refused.map((answer) => "reason" in answer && answer.reason)).toEqual(
      refused.map(() => "taken_over"),
    );
    expect((await computer.run("echo goes on")).output).toBe("goes on\n");

    const back = await computer.handBack("mira");
    expect(await back.json()).toMatchObject({ id: driver?.id, person: "mira", thread: "a" });
    expect(await (await computer.handBack("mira")).json()).toBeNull();
    expect(await textOf(computer)).toContain("Customer");
  });

  test("an action that a takeover overtakes finishes first, and its answer is withheld", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/form");
    const mira = await computer.connect("mira");
    const [x, y] = place(places, "customer");
    await computer.useScreen("run", { action: "click", x, y, button: "left", times: 1 });
    const scroll = { action: "scroll", x: 600, y: 700, direction: "down", steps: 50 } as const;
    // The scrolling alone takes a second.
    const overtaken = answered(computer.useScreen("run", scroll));
    await sleep(200);
    const first = answered(computer.takeOver("mira"));
    await sleep(100);
    const second = answered(computer.takeOver("mira"));
    await mira.write("early");
    await sleep(50);
    const back = answered(computer.handBack("mira"));
    await sleep(50);
    const refused = await computer.useScreen("run", { action: "look", area: null });
    expect(refused.status).toBe(423);
    const { status, at } = await overtaken;
    expect(status).toBe(423);
    for (const answer of await Promise.all([first, second, back])) {
      expect(answer.status).toBe(200);
      // Answers that are sent together can arrive in any order.
      expect(answer.at).toBeGreaterThan(at - 100);
    }
    expect(await textOf(computer)).not.toMatch(/early/u);
    expect((await computer.useScreen("run", { action: "look", area: null })).status).toBe(200);
  });

  test("what a driver copied is gone with the hand-back", async ({ createComputer }) => {
    const { computer } = await withPage(await createComputer(), "/form");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira");
    mira.copy("hunter2");
    const copied = async () =>
      (
        await computer.run(
          "timeout 2 xclip -o -selection primary; echo -; timeout 2 xclip -o -selection clipboard",
        )
      ).output;
    await vi.waitFor(async () => expect(await copied()).toBe("hunter2-\nhunter2"), 5000);
    await computer.handBack("mira");
    expect(await copied()).toBe("-\n");
  });

  test("a person signs in and closes the laptop, then the agent continues after idle time and sleep", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(
      await createComputer({ limits: { takeoverSeconds: 3 } }),
      "/sign-in",
    );
    const ref = refOf(await textOf(computer), "User");
    const filled = await computer.usePage("a", { action: "fill", expect: null, ref, text: "mira" });
    expect(filled).toMatchObject({ text: expect.stringContaining("mira") });
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await mira.click(place(places, "word"));
    await mira.write("hunter2");
    expect((await computer.call("GET", "/threads/a/picture")).status).toBe(423);
    expect(await computer.usePage("a", { action: "read", after: 0 })).toMatchObject({
      reason: "taken_over",
    });
    await mira.pressKey(KEYS.enter);
    mira.socket.close();
    await mira.closed;
    expect((await computer.call("POST", "/sleep")).status).toBe(409);
    await vi.waitFor(async () => {
      const current = status.parse(await (await computer.call("GET", "/status")).json());
      expect(current.driver).toBeNull();
    }, 8000);
    const welcome = await textOf(computer);
    expect(welcome).toContain("Welcome");
    expect(welcome).not.toContain("hunter2");
    await computer.goToSleep();
    await computer.sleeps();
    await computer.startSite();
    await open(computer, "/account");
    expect(await textOf(computer)).toContain("session=1; dated=1");
  });

  test("a takeover ends by itself without keys or buttons, but not while someone types", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(
      await createComputer({ limits: { takeoverSeconds: 3 } }),
      "/form",
    );
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    const driver = async () =>
      status.parse(await (await computer.call("GET", "/status")).json()).driver;
    await mira.click(place(places, "customer"));
    for (let second = 0; second < 5; second += 1) {
      await mira.write("x");
      await sleep(1000);
    }
    expect(await driver()).toMatchObject({ person: "mira", name: "mira" });
    const moving = setInterval(() => void mira.move(500 + Math.random() * 100, 600), 200);
    await vi.waitFor(async () => expect(await driver()).toBeNull(), 8000);
    clearInterval(moving);
    expect(await textOf(computer)).toContain("xxxxx");
  });
});

/** Begins while the page “/busy” in front answers nothing, and ends after its form is sent. */
async function recordWhileBusy(computer: Computer, mira: Awaited<ReturnType<Computer["connect"]>>) {
  await mira.pressKey(KEYS.escape);
  await pageGot(computer, "Escape");
  await computer.call("PUT", "/recordings/one?person=mira&thread=a");
  await mira.pressKey(KEYS.enter);
  await pageGot(computer, "/welcome  ");
  return (await actionsOf(await stopRecording(computer, "one"))).actions;
}

describe.concurrent("recording", () => {
  test("a task is recorded as actions with labels, without the password anywhere", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/sign-in");
    const mira = await computer.connect("mira");
    expect((await computer.call("PUT", "/recordings/one?person=mira&thread=a")).status).toBe(409);
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    for (const [field, words] of [
      ["user", "mira"],
      ["pin", "4711"],
      ["word", "hunter"],
    ] as const) {
      await mira.click(place(places, field));
      await pageGot(computer, `/sign-in ${field} `);
      await mira.write(words);
      await pageGot(computer, `/sign-in ${field} ${words}`);
    }
    await mira.click(place(places, "show"));
    await pageGot(computer, "/sign-in show ");
    await mira.click(place(places, "word"));
    await pageGot(computer, "/sign-in word hunter");
    await mira.write("2");
    await pageGot(computer, "/sign-in word hunter2");
    await mira.pressKey(KEYS.enter);
    await pageGot(computer, "/welcome  ");
    const { state, actions } = await actionsOf(await stopRecording(computer, "one"));

    expect(state).toBe("ended");
    const url = SITE + "/sign-in";
    const password = { role: "input", name: "Word" };
    expect(actions).toEqual([
      { kind: "navigate", url },
      { kind: "type", url, target: { role: "input", name: "User" }, value: "mira" },
      { kind: "type", url, target: { role: "input", name: "PIN" }, value: null },
      { kind: "type", url, target: password, value: null },
      { kind: "click", url, target: { role: "button", name: "Show" } },
      { kind: "type", url, target: password, value: null },
      { kind: "press", url, target: password, key: "Enter" },
      { kind: "navigate", url: SITE + "/welcome?user=…&pin=…&word=…" },
    ]);
    expect(JSON.stringify(actions)).not.toMatch(/hunter|4711/u);
  });

  test("it begins with the address and has no click that nobody made, also on a busy page", async ({
    createComputer,
  }) => {
    const { computer } = await withPage(await createComputer(), "/busy");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    const actions = await recordWhileBusy(computer, mira);
    expect(actions).toMatchObject([
      { kind: "navigate", url: SITE + "/busy" },
      { kind: "press", url: SITE + "/busy", key: "Enter" },
      { kind: "navigate" },
    ]);
  });

  test("it begins with no address rather than that of a page behind a busy one", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/opens-busy");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await mira.click(place(places, "open"));
    await pageGot(computer, "/busy field ");
    const actions = await recordWhileBusy(computer, mira);
    expect(actions).toMatchObject([
      { kind: "press", url: SITE + "/busy", key: "Enter" },
      { kind: "navigate" },
    ]);
  });

  test("the last click and the field in use are in it, also in a frame of another site", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/form");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await mira.click(place(places, "agree"));
    await mira.click(place(places, "customer"));
    await mira.write("Forma");
    await mira.click(place(places, "save"));
    const form = await actionsOf(
      await computer.call("POST", "/recordings/one/stop?person=mira&thread=a"),
    );
    expect(form.actions.map(({ kind }) => kind)).toEqual(["navigate", "check", "type", "click"]);
    await computer.handBack("mira");

    const [x, y] = place(await open(computer, "/frames"), "frame");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/two?person=mira&thread=a");
    // The field “User” is near the upper left corner of the frame.
    await mira.click([x - 250, y - 128]);
    await mira.write("jay");
    await computer.handBack("mira");
    // Handing back ends it, before anyone stops it.
    expect(await recordingIn(computer)).toMatchObject({ id: "two", state: "ended" });
    const frame = await actionsOf(await stopRecording(computer, "two"));
    expect(frame.actions.at(-1)).toMatchObject({ kind: "type", value: "jay" });
  });

  test("code fields stay private even if a page repeats their value in a button", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/codes");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await mira.click(place(places, "code"));
    await mira.write("123456");
    await mira.click(place(places, "number"));
    await mira.write("987654");
    await mira.click(place(places, "card"));
    await mira.write("45678912");
    await mira.click(place(places, "postal"));
    await mira.write("1010");
    await mira.click(place(places, "numeric"));
    await mira.write("731902");
    await mira.click(place(places, "editable"));
    await mira.write("4471");
    await mira.click(place(places, "key"));
    await mira.click(place(places, "submit"));
    await mira.click(place(places, "submit"));
    await computer.handBack("mira");
    const { actions } = await actionsOf(await stopRecording(computer, "one"));
    expect(actions.filter(({ kind }) => kind === "type")).toMatchObject([
      { value: null },
      { value: null },
      { value: null },
      { value: "1010" },
      { value: null },
      { value: null },
    ]);
    expect(JSON.stringify(actions)).not.toMatch(/123456|987654|45678912|731902|4471|sk_live/u);
    const text = await textOf(computer);
    expect(text).not.toMatch(/123456|987654|45678912/u);
    expect(text).toContain("1010");
  });

  test("a recording follows a link into a new tab", async ({ createComputer }) => {
    const { computer, places } = await withPage(await createComputer(), "/form");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await mira.click(place(places, "more"));
    await vi.waitFor(async () => {
      expect((await recordingIn(computer))?.actions).toBe(3);
    }, 5000);
    const { actions } = await actionsOf(await stopRecording(computer, "one"));
    expect(actions.slice(1)).toEqual([
      { kind: "click", target: { role: "a", name: "More" }, url: SITE + "/form" },
      { kind: "navigate", url: SITE + "/" },
    ]);
    await computer.handBack("mira");
  });

  test("a password typed after “show password” is not in it", async ({ createComputer }) => {
    const { computer, places } = await withPage(await createComputer(), "/sign-in");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await mira.click(place(places, "show"));
    await mira.click(place(places, "word"));
    await mira.write("hunter2");
    await mira.click(place(places, "user"));
    const { actions } = await actionsOf(
      await computer.call("POST", "/recordings/one/stop?person=mira&thread=a"),
    );
    expect(actions.map(({ kind }) => kind)).toEqual(["navigate", "click", "type"]);
    expect(actions.at(-1)).toMatchObject({ value: null });
  });

  test("nothing secret is left when it is pasted, typed in boxes, or repeated by the next page", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/checkout");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    mira.copy("hunter2-pasted");
    await mira.click(place(places, "word"));
    await sleep(500);
    await mira.paste();
    await mira.click(place(places, "reference"));
    await mira.write("4111111111111111");
    await mira.click(place(places, "box0"));
    for (const digit of "482913") {
      await mira.write(digit);
      await sleep(400);
    }
    await mira.click(place(places, "send"));
    await sleep(1000);
    const seen = await computer.run(
      "curl -s http://127.0.0.1:9222/json/list | grep -c 'checkout/hunter2-pasted/482913'",
    );
    expect(seen.output.trim()).not.toBe("0");
    // “Not hunter2-pasted, 482 913, 4111111111111111?” is on the button at the upper left.
    await mira.click([80, 230]);
    const other = await computer.call("POST", "/recordings/one/stop?person=jay&thread=a");
    expect(other.status).toBe(404);
    const kept = await actionsOf(
      await computer.call("POST", "/recordings/one/stop?person=mira&thread=a"),
    );
    expect(kept.page).toContain("Order 27 is placed.");
    expect(kept.actions.filter(({ kind }) => kind === "navigate").at(-1)?.url).toBe(
      SITE + "/checkout/(hidden)/(hidden)",
    );
    expect(JSON.stringify(kept)).not.toMatch(/hunter|pasted|482|913|4111/u);

    expect(await recordingIn(computer)).toMatchObject({
      id: "one",
      state: "ended",
      actions: kept.actions.length,
    });
    await computer.call("DELETE", "/recordings/one?person=jay&thread=a");
    expect((await stopRecording(computer, "one")).status).toBe(200);
    await computer.call("DELETE", "/recordings/one?person=mira&thread=a");
    expect((await stopRecording(computer, "one")).status).toBe(404);
    expect(await recordingIn(computer)).toBeNull();
  });

  test("it leaves out what was typed before it began, and a second stop does not end the next one", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/form");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await mira.click(place(places, "customer"));
    await mira.write("before");
    await sleep(300);
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await mira.click(place(places, "save"));
    const first = computer.call("POST", "/recordings/one/stop?person=mira&thread=a");
    await sleep(50);
    const next = computer.call("PUT", "/recordings/two?person=mira&thread=a");
    await sleep(50);
    const second = computer.call("POST", "/recordings/one/stop?person=mira&thread=a");
    const { actions } = await actionsOf(await first);
    expect(actions.map(({ kind }) => kind)).toEqual(["navigate", "click"]);
    expect((await next).status).toBe(200);
    await second;
    expect(await recordingIn(computer)).toMatchObject({ id: "two", state: "recording" });
  });

  test("what a page invents is dropped or cut", async ({ createComputer }) => {
    const { computer, places } = await withPage(await createComputer(), "/invented");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await mira.click(place(places, "invent"));
    const { actions } = await actionsOf(
      await computer.call("POST", "/recordings/one/stop?person=mira&thread=a"),
    );
    const invented = actions.flatMap((action) => (action.kind === "type" ? action : []));
    expect(invented.map(({ value }) => value?.length ?? null)).toEqual([null, 2000]);
    expect(invented[1]?.target.name).toHaveLength(120);
    expect(JSON.stringify(actions)).not.toMatch(/launch|leaked/u);
    mira.socket.close();
  });
});
