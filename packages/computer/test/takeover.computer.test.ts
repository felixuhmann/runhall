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

type Person = Awaited<ReturnType<Computer["connect"]>>;

/**
 * Waits until a page in the browser has what was sent to it, as “path id words” of its element in use.
 * On a slow browser a click overtakes the keys before it, and they land in another field.
 */
const pageGot = (computer: Computer, words: unknown) =>
  vi.waitFor(
    async () => {
      const { output } = await computer.run("curl -s localhost:8000/got");
      expect(output.split("\n")).toContainEqual(words);
    },
    { timeout: 20_000, interval: 100 },
  );

/** Types into the empty fields of a page, one after the other, as someone who looks at it. */
async function fill(
  computer: Computer,
  mira: Person,
  path: string,
  places: ReturnType<typeof placesIn>,
  fields: Record<string, string>,
) {
  for (const [field, words] of Object.entries(fields)) {
    await mira.click(place(places, field));
    await pageGot(computer, `${path} ${field} `);
    await mira.write(words);
    await pageGot(computer, `${path} ${field} ${words}`);
  }
}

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
    await fill(computer, mira, "/form", places, { customer: "abc" });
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
      await pageGot(computer, "/order item paper");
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
    await pageGot(computer, "/order item hang");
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
    await fill(computer, mira, "/sign-in", places, { word: "hunter2" });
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
async function recordWhileBusy(computer: Computer, mira: Person) {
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
    await fill(computer, mira, "/sign-in", places, { user: "mira", pin: "4711", word: "hunter" });
    await mira.click(place(places, "show"));
    await pageGot(computer, "/sign-in show Show");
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
    await pageGot(computer, "/form agree on");
    await fill(computer, mira, "/form", places, { customer: "Forma" });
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
    await pageGot(computer, "/sign-in user jay");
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
    await fill(computer, mira, "/codes", places, {
      code: "123456",
      number: "987654",
      card: "45678912",
      postal: "1010",
      numeric: "731902",
    });
    await mira.click(place(places, "editable"));
    await pageGot(computer, "/codes editable ....");
    await mira.write("4471");
    await pageGot(computer, expect.stringMatching(/^\/codes editable .*4471/u));
    await mira.click(place(places, "key"));
    await pageGot(computer, "/codes  ");
    await mira.click(place(places, "submit"));
    await pageGot(computer, "/codes submit Sent 123456");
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
    await pageGot(computer, "/sign-in show Show");
    await fill(computer, mira, "/sign-in", places, { word: "hunter2" });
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
    await vi.waitFor(async () => {
      const { output } = await computer.run("timeout 2 xclip -o -selection clipboard");
      expect(output).toBe("hunter2-pasted");
    }, 5000);
    await mira.click(place(places, "word"));
    await pageGot(computer, "/checkout word ");
    await mira.paste();
    await pageGot(computer, "/checkout word hunter2-pasted");
    await fill(computer, mira, "/checkout", places, { reference: "4111111111111111" });
    await mira.click(place(places, "box0"));
    for (const [index, digit] of ["4", "8", "2", "9", "1", "3"].entries()) {
      await pageGot(computer, `/checkout box${index} `);
      await mira.write(digit);
    }
    await pageGot(computer, "/checkout box5 3");
    await mira.click(place(places, "send"));
    await pageGot(computer, "/checkout/hunter2-pasted/482913  ");
    // A button over the whole page shows all three.
    await mira.click(place(places, "word"));
    await pageGot(
      computer,
      "/checkout/hunter2-pasted/482913 again Not hunter2-pasted, 482 913, 4111111111111111?",
    );
    const other = await computer.call("POST", "/recordings/one/stop?person=jay&thread=a");
    expect(other.status).toBe(404);
    const kept = await actionsOf(
      await computer.call("POST", "/recordings/one/stop?person=mira&thread=a"),
    );
    expect(kept.page).toContain("Order 27 is placed.");
    expect(kept.actions.at(-1)).toMatchObject({
      kind: "click",
      target: { role: "button", name: "Not (hidden), (hidden), (hidden)?" },
    });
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

  test("a password that was corrected in its field is not in it", async ({ createComputer }) => {
    const { computer, places } = await withPage(await createComputer(), "/tries");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await fill(computer, mira, "/tries", places, { word: "swordfish" });
    // Nobody gets anything of a recording that runs.
    const running = await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    expect(await actionsOf(running)).toEqual({ state: "recording", actions: [], page: null });
    await mira.click(place(places, "go"));
    await pageGot(computer, "/tries/swordfish go You tried swordfish");
    await mira.click(place(places, "word"));
    await pageGot(computer, "/tries/swordfish word swordfish");
    for (const _ of "swordfish") {
      await mira.pressKey(KEYS.backspace);
    }
    await pageGot(computer, "/tries/swordfish word ");
    await mira.write("marlin");
    await pageGot(computer, "/tries/swordfish word marlin");
    const kept = await actionsOf(await stopRecording(computer, "one"));
    expect(kept.actions.at(-1)?.url).toBe(SITE + "/tries/(hidden)");
    expect(kept.page).toContain("You tried (hidden)");
    expect(JSON.stringify(kept)).not.toMatch(/swordfish|marlin/u);
  });

  test("a password is kept when someone goes on typing after Enter or a button that leaves the focus", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/tries");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await fill(computer, mira, "/tries", places, { word: "swordfish" });
    await mira.pressKey(KEYS.enter);
    await mira.write("!");
    await pageGot(computer, "/tries/swordfish word swordfish!");
    await mira.click(place(places, "stay"));
    await mira.write("?");
    await pageGot(computer, "/tries/swordfish! word swordfish!?");
    const kept = await actionsOf(await stopRecording(computer, "one"));
    expect(kept.page).toContain("/(hidden)/(hidden)");
    // Hiding only the first one would leave the end of the second one.
    expect(kept.page).not.toContain("(hidden)!");
    expect(JSON.stringify(kept)).not.toContain("swordfish");
  });

  test("a recording is kept back until a busy page has reported a password", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/tries");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await fill(computer, mira, "/tries", places, { reference: "swordfish" });
    await mira.pressKey(KEYS.escape);
    await pageGot(computer, "/held");
    await mira.click(place(places, "word"));
    await mira.write("swordfish");
    const refusals = [
      await stopRecording(computer, "one"),
      await computer.call("PUT", "/recordings/one?person=mira&thread=a"),
    ];
    await computer.handBack("mira");
    refusals.push(await stopRecording(computer, "one"));
    for (const refused of refusals) {
      expect(refused.status).toBe(409);
      expect(await problemOf(refused)).toMatchObject({ reason: "busy" });
    }
    expect(await recordingIn(computer)).toMatchObject({ id: "one", state: "ended", actions: 3 });

    await computer.run("curl -s localhost:8000/free");
    // The page has the password by now, and only the recording leaves it out.
    await pageGot(computer, "/tries word swordfish");
    const kept = await actionsOf(await stopRecording(computer, "one"));
    expect(kept.actions.map(({ kind }) => kind)).toEqual(["navigate", "type", "press"]);
    expect(kept.actions[1]).toMatchObject({ value: "(hidden)" });
    expect(JSON.stringify(kept)).not.toContain("swordfish");
  });

  test.for(["move", "remove"])(
    "a page that hangs does not keep a recording back after someone chose %s",
    async (button, { createComputer }) => {
      const { computer, places } = await withPage(await createComputer(), "/holds");
      const mira = await computer.connect("mira");
      await computer.takeOver("mira", "a");
      await computer.call("PUT", "/recordings/one?person=mira&thread=a");
      const [x, y] = place(places, "frame");
      // The field “Reference” is near the upper left corner of the frame.
      await mira.click([x - 250, y - 128]);
      await mira.write("jay");
      await pageGot(computer, "/tries reference jay");
      await mira.pressKey(KEYS.escape);
      await pageGot(computer, "/held");
      expect((await stopRecording(computer, "one")).status).toBe(409);
      const stopped = stopRecording(computer, "one");
      // While the pages are asked, which takes up to 2 seconds.
      await sleep(1000);
      await mira.click(place(places, button));
      const { actions } = await actionsOf(await stopped);
      expect(actions).toContainEqual(expect.objectContaining({ kind: "type", value: "jay" }));
    },
  );

  test("a recording can be dropped while a page hangs", async ({ createComputer }) => {
    const { computer } = await withPage(await createComputer(), "/tries");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await mira.pressKey(KEYS.escape);
    await pageGot(computer, "/held");
    expect((await stopRecording(computer, "one")).status).toBe(409);
    await computer.call("DELETE", "/recordings/one?person=mira&thread=a");
    expect(await recordingIn(computer)).toBeNull();
    expect((await computer.handBack("mira")).status).toBe(200);
    expect((await computer.takeOver("jay", "b")).status).toBe(200);
  });

  test("a frame that never got a page does not keep a recording back", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/unloaded");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await computer.call("PUT", "/recordings/one?person=mira&thread=a");
    await fill(computer, mira, "/unloaded", places, { note: "jay" });
    const { actions } = await actionsOf(await stopRecording(computer, "one"));
    expect(actions.at(-1)).toMatchObject({ kind: "type", value: "jay" });
  });

  test("it leaves out what was typed before it began, and a second stop does not end the next one", async ({
    createComputer,
  }) => {
    const { computer, places } = await withPage(await createComputer(), "/form");
    const mira = await computer.connect("mira");
    await computer.takeOver("mira", "a");
    await fill(computer, mira, "/form", places, { customer: "before" });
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
    await pageGot(computer, "/invented invent Invent");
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
