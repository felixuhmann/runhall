import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, vi } from "vite-plus/test";
import { NEXT_IMAGE } from "./docker-setup.ts";
import { place, placesIn, refOf, test } from "./harness.ts";
import type { Computer } from "./harness.ts";

const SITE = "http://127.0.0.1:8000";

async function withSite(createComputer: () => Promise<Computer>) {
  const computer = await createComputer();
  await computer.startSite();
  return computer;
}

async function open(computer: Computer, thread: string, path: string) {
  const answer = await computer.usePage(thread, { action: "open", url: SITE + path });
  if (!("text" in answer)) {
    throw new Error(answer.message);
  }
  return answer;
}

async function read(computer: Computer) {
  const page = await computer.usePage("a", { action: "read", after: 0 });
  if (!("text" in page)) {
    throw new Error(page.message);
  }
  return page.text;
}

const at = ([x, y]: [number, number]) => ({ x, y, button: "left" as const, times: 1 });

/** A JPEG says its size after the marker C0. */
function sizeOf(image: Buffer) {
  const start = image.indexOf(Buffer.from([0xff, 0xc0]));
  return { height: image.readUInt16BE(start + 5), width: image.readUInt16BE(start + 7) };
}

describe.concurrent("browser", () => {
  test("a page is read as elements with references, and actions work on them", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    let { text } = await open(computer, "a", "/form");
    const act = async (action: Parameters<Computer["usePage"]>[1]) => {
      const answer = await computer.usePage("a", action);
      text = "text" in answer ? answer.text : text;
      return answer;
    };
    await act({
      action: "fill",
      expect: null,
      ref: refOf(text, "Customer"),
      text: "Größe & Söhne",
    });
    await act({ action: "select", expect: null, ref: refOf(text, "Country"), text: "Italy" });
    await act({ action: "click", expect: null, ref: refOf(text, "Agree") });
    await act({ action: "click", expect: null, ref: refOf(text, "Save") });
    expect(text).toContain("Saved Größe & Söhne");
    expect(text).toMatch(/option "Italy" \[selected\]/u);
    expect(text).toMatch(/checkbox "Agree" \[checked\]/u);

    const asked = await act({ action: "click", expect: null, ref: refOf(text, "Delete") });
    expect(asked).toMatchObject({ notes: ["The page showed “Delete it?”. It was cancelled."] });
    expect(text).toContain("Kept");

    await act({ action: "press", expect: null, ref: refOf(text, "Count"), key: "Enter" });
    expect(text).toContain("Clicks 1");

    const gone = await act({ action: "click", expect: null, ref: "e999" });
    expect(gone).toMatchObject({ reason: "failed", message: expect.stringContaining("no longer") });
  });

  test("an approval is only good for the element as shown, for every reference action", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const html = `<body onkeydown="for (const el of document.querySelectorAll('[aria-label]')) el.setAttribute('aria-label', 'Changed')"><button>Change</button>
      <button aria-label="Cancel" onclick="document.body.append('Acted')">Cancel</button>
      <input aria-label="Customer"><select aria-label="Country"><option>Italy</option></select>`;
    await computer.usePage("a", {
      action: "open",
      url: "data:text/html," + encodeURIComponent(html),
    });
    const text = await read(computer);
    const approved = (name: string) => {
      const ref = refOf(text, name);
      return {
        ref,
        expect:
          text
            .split("\n")
            .find((line) => line.includes("[ref=" + ref + "]"))
            ?.trim() ?? "",
      };
    };
    expect(await computer.usePage("a", { action: "hover", ...approved("Change") })).toMatchObject({
      text: expect.stringContaining("Cancel"),
    });
    expect((await computer.useScreen("first", { action: "press", keys: "a" })).status).toBe(200);
    for (const action of [
      { action: "click", ...approved("Cancel") },
      { action: "press", ...approved("Cancel"), key: "Enter" },
      { action: "hover", ...approved("Cancel") },
      { action: "fill", ...approved("Customer"), text: "Acted" },
      { action: "select", ...approved("Country"), text: "Italy" },
    ] as const) {
      expect(await computer.usePage("a", action)).toMatchObject({
        reason: "failed",
        message: expect.stringMatching(/Read (it|the page) again/u),
      });
    }
    expect(await read(computer)).toContain("Changed");
    expect(await read(computer)).not.toContain("Acted");
  });

  test("two threads can download at once, keeping the files each already has", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    await computer.call(
      "PUT",
      "/files?path=threads/a/report.txt&overwrite=true",
      Buffer.from("keep"),
    );
    await Promise.all(
      ["a", "b"].map(async (thread) => {
        const { text } = await open(computer, thread, "/form");
        const answer = await computer.usePage(thread, {
          action: "click",
          expect: null,
          ref: refOf(text, "Report"),
        });
        const file = thread === "a" ? "report 2.txt" : "report.txt";
        expect(answer).toMatchObject({ notes: [`Downloaded to ~/threads/${thread}/${file}`] });
        expect((await computer.run(`cat ~/threads/${thread}/"${file}"`)).output).toBe("report");
      }),
    );
    expect((await computer.run("cat ~/threads/a/report.txt")).output).toBe("keep");
  });

  test("a reference works only in the thread and document it came from", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    const [a, b] = await Promise.all([open(computer, "a", "/form"), open(computer, "b", "/form")]);
    const ref = refOf(a.text, "Count");
    const click = { action: "click", expect: null, ref } as const;
    expect(b.text).toContain("Count");
    await open(computer, "a", "/form");
    for (const thread of ["a", "b"]) {
      expect(await computer.usePage(thread, click)).toMatchObject({
        reason: "failed",
        message: expect.stringContaining("Read the page again"),
      });
    }
  });

  test("a file chooser leaves the page ready for the next action", async ({ createComputer }) => {
    const computer = await withSite(createComputer);
    const { text } = await open(computer, "a", "/choose");
    const answer = await computer.usePage("a", {
      action: "click",
      expect: null,
      ref: refOf(text, "Choose"),
    });
    expect(answer).toMatchObject({ notes: [expect.stringContaining("file chooser")] });
    const ref = refOf("text" in answer ? answer.text : "", "Continue");
    expect(await computer.usePage("a", { action: "click", expect: null, ref })).toMatchObject({
      text: expect.stringContaining("Ready"),
    });
  });

  test("an iframe reload leaves the main page references alone", async ({ createComputer }) => {
    const computer = await withSite(createComputer);
    const { text } = await open(computer, "a", "/ticker");
    await sleep(900);
    const clicked = await computer.usePage("a", {
      action: "click",
      expect: null,
      ref: refOf(text, "Go"),
    });
    expect(clicked).toMatchObject({ text: expect.stringContaining("Done") });
  });

  test("another thread opens in the background without taking the keyboard", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    const { text } = await open(computer, "a", "/form");
    await computer.useScreen("first", {
      action: "click",
      ...at(place(placesIn(text), "customer")),
    });
    await open(computer, "b", "/form");
    expect((await computer.useScreen("first", { action: "type", text: "fromA" })).status).toBe(200);
    expect(await read(computer)).toContain("fromA");
    const other = await computer.usePage("b", { action: "read", after: 0 });
    expect(JSON.stringify(other)).not.toContain("fromA");
  });

  test("typing brings the background thread forward even after filling by reference", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    await open(computer, "a", "/form");
    const { text } = await open(computer, "b", "/form");
    await computer.usePage("b", {
      action: "fill",
      ref: refOf(text, "Customer"),
      expect: null,
      text: "fromB",
    });
    expect(
      (await computer.useScreen("second", { action: "type", text: "typed" }, "b")).status,
    ).toBe(200);
    expect(await read(computer)).not.toContain("typed");
    expect(await computer.usePage("b", { action: "read", after: 0 })).toMatchObject({
      text: expect.stringContaining("fromBtyped"),
    });
  });

  test("a thread without a tab cannot type in another thread’s tab", async ({ createComputer }) => {
    const computer = await withSite(createComputer);
    await open(computer, "a", "/form");
    await open(computer, "b", "/form");
    await computer.takeOver("mira", "b");
    await computer.handBack("mira");
    const input = await computer.useScreen("first", { action: "type", text: "wrongtab" }, "c");
    expect(input.status).toBe(409);
    expect(await input.json()).toMatchObject({
      message: expect.stringContaining("another thread"),
    });
    expect(JSON.stringify(await computer.usePage("b", { action: "read", after: 0 }))).not.toContain(
      "wrongtab",
    );
  });

  test("a slow download reports its destination before the file arrives", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    const { text } = await open(computer, "a", "/files");
    const answer = await computer.usePage("a", {
      action: "click",
      expect: null,
      ref: refOf(text, "Slow"),
    });
    expect(answer).toMatchObject({ notes: ["Downloading to ~/threads/a/slow.bin"] });
    expect(await (await computer.call("GET", "/status")).json()).toMatchObject({ downloads: 1 });
    await vi.waitFor(async () => {
      expect(await computer.usePage("a", { action: "read", after: 0 })).toMatchObject({
        notes: ["Downloaded to ~/threads/a/slow.bin"],
      });
    }, 15_000);
    expect((await computer.run("wc -c < ~/threads/a/slow.bin")).output.trim()).toBe(
      String(3 * 1024 * 1024 + 1024),
    );
  });

  test.for(["Large", "Endless"])(
    "a %s download stops at the limit and allows sleep",
    async (name, { createComputer }) => {
      const computer = await createComputer({
        limits: { downloadSeconds: 3, downloadBytes: 1024 * 1024 },
      });
      await computer.startSite();
      const { text } = await open(computer, "a", "/files");
      await computer.usePage("a", { action: "click", expect: null, ref: refOf(text, name) });
      await vi.waitFor(async () => {
        expect(await (await computer.call("GET", "/status")).json()).toMatchObject({
          downloads: 0,
        });
        const answer = await computer.usePage("a", { action: "read", after: 0 });
        expect(answer).toMatchObject({
          notes: [expect.stringContaining(name === "Large" ? "size limit" : "time limit")],
        });
      }, 6000);
      await vi.waitFor(async () => {
        expect((await computer.run("find ~/threads/a ~/.runhall/downloads -type f")).output).toBe(
          "",
        );
      }, 5000);
      expect((await computer.call("POST", "/sleep")).status).toBe(204);
    },
  );

  test("a long page is read in parts", async ({ createComputer }) => {
    const computer = await withSite(createComputer);
    const first = await open(computer, "a", "/long");
    expect(first.text).toContain("Row 0");
    expect(first.next).toBe(first.text.length);
    expect(first.text.length).toBeLessThanOrEqual(16_000);
    expect(first.text).not.toMatch(/\[ref=\w*$/u);
    const second = await computer.usePage("a", { action: "read", after: first.next ?? 0 });
    expect(second).toMatchObject({ next: expect.any(Number) });
    expect("text" in second && second.text).toMatch(/Row \d+/u);
    expect("text" in second && second.text).not.toContain("Row 0");
    const clicked = await computer.usePage("a", {
      action: "click",
      expect: null,
      ref: refOf(first.text, "First"),
    });
    expect(clicked).toMatchObject({ text: expect.stringContaining("Done") });
  });

  test("passwords are hidden, also in frames, in shadow roots and after “show password”", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    const { text } = await open(computer, "a", "/frames");
    await computer.usePage("a", {
      action: "fill",
      expect: null,
      ref: refOf(text, "User"),
      text: "mira",
    });
    const ref = refOf(await read(computer), "Word");
    const typed = await computer.usePage("a", {
      action: "fill",
      expect: null,
      ref,
      text: "hunter2",
    });
    const shown = await computer.usePage("a", {
      action: "click",
      expect: null,
      ref: refOf(await read(computer), "Show"),
    });
    for (const answer of [typed, shown]) {
      expect(answer).toMatchObject({ text: expect.stringContaining("mira") });
      expect(answer).toMatchObject({ text: expect.stringMatching(/Word.*: \(hidden\)/u) });
      expect(JSON.stringify(answer)).not.toContain("hunter2");
    }
    const shadow = await open(computer, "b", "/form");
    expect(shadow.text).toMatch(/Hidden secret.*: \(hidden\)/u);
    expect(shadow.text).not.toContain("in-the-shadow");
  });

  test("a password typed after “show password” is hidden too", async ({ createComputer }) => {
    const computer = await withSite(createComputer);
    for (const path of ["/sign-in", "/shadow"]) {
      const { text } = await open(computer, "a", path);
      await computer.usePage("a", { action: "click", expect: null, ref: refOf(text, "Show") });
      const ref = refOf(await read(computer), "Word");
      // Too short to be hidden by its value.
      const typed = await computer.usePage("a", { action: "fill", expect: null, ref, text: "xyz" });
      expect(typed).toMatchObject({ text: expect.stringMatching(/Word.*: \(hidden\)/u) });
      expect(JSON.stringify(typed)).not.toContain("xyz");
    }
  });

  test("a password that a form puts into the address reaches the agent nowhere", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    const { text } = await open(computer, "a", "/sign-in");
    await computer.usePage("a", {
      action: "fill",
      expect: null,
      ref: refOf(text, "User"),
      text: "mira",
    });
    const ref = refOf(await read(computer), "Word");
    await computer.usePage("a", { action: "fill", expect: null, ref, text: 'hunter 2&"ü' });
    const sent = await computer.usePage("a", {
      action: "click",
      expect: null,
      ref: refOf(await read(computer), "Sign in"),
    });
    expect(sent).toMatchObject({
      url: SITE + "/welcome?user=mira&pin=&word=(hidden)",
      text: expect.stringContaining("/account?user=mira&pin=&word=(hidden)"),
    });
    expect(JSON.stringify(sent)).not.toContain("hunter");
  });

  test("an action whose answer is lost happened once, and reading again shows what came of it", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    await open(computer, "a", "/form");
    for (const name of ["Count", "Delete"]) {
      const click = { action: "click", expect: null, ref: refOf(await read(computer), name) };
      const lost = computer.send("POST", "/threads/a/page", click, AbortSignal.timeout(300));
      await expect(lost).rejects.toThrow("timeout");
      await vi.waitFor(async () => {
        expect(await read(computer)).toContain(name === "Count" ? "Clicks 1" : "Kept");
      }, 10_000);
    }
    for (let time = 0; time < 2; time += 1) {
      expect(await computer.usePage("a", { action: "read", after: 0 })).toMatchObject({
        text: expect.stringMatching(/Clicks 1\b[\s\S]*Kept/u),
        notes: ["The page showed “Delete it?”. It was cancelled."],
      });
    }
    const next = await computer.usePage("a", {
      action: "hover",
      expect: null,
      ref: refOf(await read(computer), "Count"),
    });
    expect(next).toMatchObject({ notes: [] });
  });

  test("each thread has its own tab, and a page that opens in a new one belongs to the same thread", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    const { text } = await open(computer, "a", "/form");
    await open(computer, "b", "/sign-in");
    await computer.usePage("a", { action: "click", expect: null, ref: refOf(text, "More") });
    await vi.waitFor(async () => {
      const opened = await computer.usePage("a", { action: "read", after: 0 });
      expect(opened).toMatchObject({
        url: SITE + "/",
        text: expect.stringContaining("Größe 你好 😀"),
      });
    }, 5000);
    const other = await computer.usePage("b", { action: "read", after: 0 });
    expect(other).toMatchObject({ url: SITE + "/sign-in" });
    const nothing = await computer.usePage("c", { action: "read", after: 0 });
    expect(nothing).toMatchObject({ message: expect.stringContaining("no open page") });

    const picture = await computer.call("GET", "/threads/b/picture");
    expect(sizeOf(Buffer.from(await picture.arrayBuffer())).width).toBeGreaterThan(1000);
  });

  test("sign-ins survive sleep at once, a new image, and a crash after a while", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    const account = async () => {
      await computer.startSite();
      return (await open(computer, "a", "/account")).text;
    };
    await open(computer, "a", "/welcome");
    expect((await computer.call("POST", "/sleep")).status).toBe(204);
    await computer.sleeps();
    expect(await account()).toContain("session=1; dated=1");

    await computer.stop();
    await computer.replaceContainer(NEXT_IMAGE);
    expect(await account()).toContain("session=1; dated=1");

    await computer.kill();
    expect(await account()).toContain("session=1; dated=1");
  });

  test("a browser that a person closed or that crashed comes back", async ({ createComputer }) => {
    const computer = await withSite(createComputer);
    await open(computer, "a", "/form");
    await computer.run('kill -KILL "$(pgrep -o -x chromium)"; sleep 3');
    const lost = await computer.usePage("a", { action: "read", after: 0 });
    expect(lost).toMatchObject({ message: expect.stringContaining("Open the page again") });
    expect((await open(computer, "a", "/form")).text).toContain("Customer");
  });
});

describe.concurrent("desktop", () => {
  test("mouse and keyboard work at the coordinates of the picture, with any characters", async ({
    createComputer,
  }) => {
    const computer = await withSite(createComputer);
    const { text } = await open(computer, "a", "/form");
    const places = placesIn(text);
    const words = "Größe ê 你好 ABC";
    await computer.useScreen("run", { action: "click", ...at(place(places, "customer")) });
    await computer.useScreen("run", { action: "type", text: words });
    const after = await computer.useScreen("run", {
      action: "click",
      ...at(place(places, "save")),
    });
    expect(sizeOf(Buffer.from(await after.arrayBuffer()))).toEqual({ width: 1280, height: 800 });
    const answer = await computer.usePage("a", { action: "read", after: 0 });
    expect(answer).toMatchObject({ text: expect.stringContaining("Saved " + words) });

    const area = { x: 100, y: 100, width: 300, height: 200 };
    const closeUp = await computer.useScreen("run", { action: "look", area });
    expect(sizeOf(Buffer.from(await closeUp.arrayBuffer()))).toEqual({ width: 600, height: 400 });
  });

  test("drag holds the mouse down until the target", async ({ createComputer }) => {
    const computer = await withSite(createComputer);
    const { text } = await open(computer, "a", "/drag");
    const places = placesIn(text);
    const [x, y] = place(places, "start");
    const [toX, toY] = place(places, "end");
    expect((await computer.useScreen("first", { action: "drag", x, y, toX, toY })).status).toBe(
      200,
    );
    expect(await read(computer)).toContain("Moved");
  });

  test("typing works in a terminal", async ({ createComputer }) => {
    const computer = await createComputer();
    await computer.useScreen("run", { action: "look", area: null });
    await computer.run(
      "xfce4-terminal > /dev/null 2>&1 & until xdotool getactivewindow getwindowname | grep Terminal; do sleep 0.2; done; sleep 1",
    );
    await computer.useScreen("run", { action: "type", text: "echo 'Größe ê 你好' > ~/typed" });
    await computer.useScreen("run", { action: "press", keys: "Return" });
    expect((await computer.run("cat ~/typed")).output).toBe("Größe ê 你好\n");
  });

  test("Stop also drops the next action waiting for the mouse", async ({ createComputer }) => {
    const computer = await withSite(createComputer);
    await open(computer, "a", "/form");
    const scroll = computer.useScreen("first", {
      action: "scroll",
      x: 500,
      y: 500,
      direction: "down",
      steps: 50,
    });
    await sleep(200);
    const queued = computer.useScreen("first", { action: "type", text: "late" });
    await sleep(150);
    await computer.call("DELETE", "/runs/first");
    expect((await scroll).status).toBe(200);
    expect((await queued).status).toBe(422);
    expect(await read(computer)).not.toContain("late");
  });

  test("one run has the mouse until it ends or is stopped, and others may look", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const click = { action: "click", x: 600, y: 400, button: "left", times: 1 } as const;
    expect((await computer.useScreen("first", click)).status).toBe(200);
    expect((await computer.useScreen("second", click)).status).toBe(409);
    expect((await computer.useScreen("second", { action: "look", area: null })).status).toBe(200);
    expect((await computer.call("DELETE", "/runs/first/mouse")).status).toBe(204);
    expect((await computer.useScreen("second", click)).status).toBe(200);
    await computer.call("DELETE", "/runs/second");
    expect((await computer.useScreen("first", click)).status).toBe(200);
  });
});
