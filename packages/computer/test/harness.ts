import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { json, text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { test as base } from "vite-plus/test";
import { WebSocket } from "ws";
import { z } from "zod";
import { containerOptions, defaultLimits } from "../src/container.ts";
import { commandOutput, CONTROL_PORT, page, problem } from "../src/contract.ts";
import type { PageAction, ScreenAction } from "../src/contract.ts";
import { dockerSocket, IMAGE, LABEL, NETWORK } from "./docker-setup.ts";

/** One request to Docker. Answers that are expected to fail are read by their status. */
export function docker(method: string, path: string, body?: unknown) {
  return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    const options = { socketPath: dockerSocket(), method, path: "/v1.44" + path };
    httpRequest({ ...options, headers: { "content-type": "application/json" } }, (response) => {
      const isJson = response.headers["content-type"]?.includes("json");
      (isJson ? json(response) : text(response)).then(
        (content) => resolve({ status: response.statusCode ?? 0, body: content }),
        reject,
      );
    })
      .on("error", reject)
      .end(body === undefined ? "" : JSON.stringify(body));
  });
}

const inspected = z.object({
  State: z.object({ Running: z.boolean() }),
  NetworkSettings: z.object({
    Ports: z.record(z.string(), z.array(z.object({ HostPort: z.string() })).nullable()),
  }),
});

/** A computer of its own, which wakes with each request as the worker of Runhall will do it. */
async function startComputer(
  options: {
    limits?: Partial<typeof defaultLimits>;
    closedAddresses?: Array<string>;
    /** Keeps the home folder in memory, where it can be full. It does not survive sleep there. */
    homeMegabytes?: number;
  } = {},
) {
  const name = "runhall-test-" + randomUUID();
  const key = randomBytes(32).toString("hex");
  const labels = { [LABEL.name]: LABEL.value };
  const { homeMegabytes } = options;
  await docker("POST", "/volumes/create", {
    Name: name,
    Labels: labels,
    ...(homeMegabytes && {
      DriverOpts: { type: "tmpfs", device: "tmpfs", o: `size=${homeMegabytes}m` },
    }),
  });

  async function createContainer(image: string) {
    const body = containerOptions({
      image,
      key,
      volume: name,
      network: NETWORK,
      labels,
      closedAddresses: options.closedAddresses ?? [],
      limits: { ...defaultLimits, ...options.limits },
    });
    const { status, body: answer } = await docker("POST", "/containers/create?name=" + name, body);
    if (status !== 201) {
      throw new Error(JSON.stringify(answer));
    }
  }
  await createContainer(IMAGE);
  const remove = async () => {
    await docker("DELETE", `/containers/${name}?force=true`);
    await docker("DELETE", "/volumes/" + name);
  };

  let port = "0";
  const inspect = async () =>
    inspected.parse((await docker("GET", `/containers/${name}/json`)).body);
  const isRunning = async () => (await inspect()).State.Running;

  async function wake() {
    await docker("POST", `/containers/${name}/start`);
    const ports = (await inspect()).NetworkSettings.Ports[CONTROL_PORT + "/tcp"];
    port = ports?.[0]?.HostPort ?? "0";
  }

  const request = (method: string, path: string, init: RequestInit & { duplex?: "half" }) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      ...init,
      method,
      headers: { authorization: "Bearer " + key },
    });

  /** One attempt, without waking. */
  const send = (method: string, path: string, body?: unknown, signal: AbortSignal | null = null) =>
    request(method, path, {
      body: Buffer.isBuffer(body) ? new Uint8Array(body) : (JSON.stringify(body) ?? null),
      signal,
    });

  /** Sends the first part of a body now and the second one after `until`. */
  const sendSlowly = (path: string, [first, second]: [string, string], until: Promise<unknown>) => {
    const body = new ReadableStream({
      async start(controller) {
        controller.enqueue(Buffer.from(first));
        await until;
        controller.enqueue(Buffer.from(second));
        controller.close();
      },
    });
    return request("PUT", path, { body, duplex: "half" });
  };

  /** For what may be repeated after a lost answer. */
  async function call(method: string, path: string, body?: unknown) {
    const giveUpAt = Date.now() + 30_000;
    while (Date.now() < giveUpAt) {
      const response = await send(method, path, body).catch(() => null);
      if (response && response.status !== 503) {
        return response;
      }
      await wake();
      await sleep(50);
    }
    const logs = await docker("GET", `/containers/${name}/logs?stdout=true&stderr=true&tail=20`);
    throw new Error("The computer does not wake up. " + String(logs.body));
  }

  /** For actions. They are sent once, to a computer that is awake. */
  async function act(path: string, body: unknown) {
    await call("GET", "/status");
    return await send("POST", path, body);
  }

  const read = async (run: string, id: string, query = "after=-60000") =>
    commandOutput.parse(await (await call("GET", `/runs/${run}/commands/${id}?${query}`)).json());

  const start = (run: string, id: string, command: string, folder = "threads/test") =>
    call("PUT", `/runs/${run}/commands/${id}`, { command, folder });

  /** Waits for the end of a command and returns the last part of its output. */
  async function run(command: string) {
    const id = randomUUID();
    await start("test", id, command);
    for (;;) {
      const { state, size } = await read("test", id);
      if (state.state !== "running") {
        const { output } = await read("test", id);
        return { output, state };
      }
      await read("test", id, `after=${size}&wait=10`);
    }
  }

  return {
    name,
    key,
    remove,
    isRunning,
    wake,
    send,
    sendSlowly,
    call,
    start,
    read,
    run,
    stop: () => docker("POST", `/containers/${name}/stop`),
    kill: () => docker("POST", `/containers/${name}/kill`),
    /**
     * Asks again after a refusal, as the worker does. A viewer or a request that just ended still
     * counts until the computer has seen its connection close.
     */
    async goToSleep() {
      const until = Date.now() + 5000;
      while ((await call("POST", "/sleep")).status !== 204) {
        if (Date.now() > until) {
          throw new Error("The computer stays in use.");
        }
        await sleep(100);
      }
    },
    sleeps: async () => {
      while (await isRunning()) {
        await sleep(50);
      }
    },
    /** What an update does: another container with the same home. */
    async replaceContainer(image: string) {
      await docker("DELETE", "/containers/" + name);
      await createContainer(image);
    },
    async startSite() {
      const site = await readFile(new URL("site.mjs", import.meta.url));
      await call("PUT", "/files?path=site.mjs&overwrite=true", site);
      await run(
        "nohup node ~/site.mjs > ~/site.log 2>&1 & until curl -so /dev/null localhost:8000; do sleep 0.1; done",
      );
    },
    async usePage(thread: string, action: PageAction) {
      const response = await act(`/threads/${thread}/page`, action);
      return (response.ok ? page : problem).parse(await response.json());
    },
    useScreen: (run: string, action: ScreenAction, thread = "a") =>
      act(`/runs/${run}/screen?thread=${thread}`, action),
    takeOver: (person: string, thread: string | null = null) =>
      call("PUT", "/driver", { person, name: person, thread }),
    handBack: (person: string) => call("DELETE", "/driver?person=" + person),
    connect: (person: string, access: "watch" | "act" = "act", origin?: string) =>
      connectViewer(`ws://127.0.0.1:${port}/viewers?person=${person}&access=${access}`, {
        authorization: "Bearer " + key,
        ...(origin && { origin }),
      }),
  };
}

export type Computer = Awaited<ReturnType<typeof startComputer>>;

/** Computers are removed with the end of their test, because each desktop takes memory. */
export const test = base.extend<{ createComputer: typeof startComputer }>({
  // oxlint-disable-next-line no-empty-pattern -- Vitest reads the fixtures that this one needs from it.
  createComputer: async ({}, provide) => {
    const computers: Array<Computer> = [];
    await provide(async (options) => {
      const computer = await startComputer(options);
      computers.push(computer);
      return computer;
    });
    await Promise.all(computers.map((computer) => computer.remove()));
  },
});

/** A viewer that speaks only as much VNC as the tests need. Resolves once the screen has greeted it. */
export async function connectViewer(url: string, headers: Record<string, string>) {
  const socket = new WebSocket(url, { headers });
  const closed = new Promise<void>((resolve) => {
    socket.on("close", () => resolve());
  });
  let received = Buffer.alloc(0);
  socket.on("message", (data: Buffer) => {
    received = Buffer.concat([received, data]);
  });
  const until = async (bytes: number) => {
    while (received.length < bytes && socket.readyState <= WebSocket.OPEN) {
      await sleep(10);
    }
  };
  await once(socket, "open");
  await until(12);
  // Viewers send only binary messages, and Runhall passes on nothing else.
  socket.send(Buffer.from("RFB 003.008\n"));
  await until(14);
  socket.send(Buffer.from([1]));
  await until(18);
  socket.send(Buffer.from([1]));
  await until(18 + 24);

  const pressKey = async (keysym: number) => {
    for (const isDown of [1, 0]) {
      const message = Buffer.from([4, isDown, 0, 0, 0, 0, 0, 0]);
      message.writeUInt32BE(keysym, 4);
      socket.send(message);
    }
    await sleep(15);
  };
  const pointer = (buttons: number, x: number, y: number) => {
    const message = Buffer.from([5, buttons, 0, 0, 0, 0]);
    message.writeUInt16BE(x, 2);
    message.writeUInt16BE(y, 4);
    socket.send(message);
  };
  return {
    socket,
    closed,
    copy(words: string) {
      const message = Buffer.alloc(8);
      message.writeUInt8(6);
      message.writeUInt32BE(words.length, 4);
      socket.send(Buffer.concat([message, Buffer.from(words, "latin1")]));
    },
    async picture() {
      // After ServerInit and its desktop name comes a raw rectangle of 8 by 8 pixels.
      const offset = 42 + received.readUInt32BE(38);
      socket.send(Buffer.from([3, 0, 0, 0, 0, 0, 0, 8, 0, 8]));
      await until(offset + 16 + 8 * 8 * 4);
      return received.subarray(offset, offset + 16);
    },
    size: () => ({ width: received.readUInt16BE(18), height: received.readUInt16BE(20) }),
    pressKey,
    async write(words: string) {
      for (const character of words) {
        await pressKey(character.codePointAt(0) ?? 0);
      }
    },
    async paste() {
      for (const [keysym, isDown] of [
        [0xff_e3, 1],
        [0x76, 1],
        [0x76, 0],
        [0xff_e3, 0],
      ] as const) {
        const message = Buffer.from([4, isDown, 0, 0, 0, 0, 0, 0]);
        message.writeUInt32BE(keysym, 4);
        socket.send(message);
        await sleep(30);
      }
      await sleep(300);
    },
    async move(x: number, y: number) {
      pointer(0, x, y);
      await sleep(15);
    },
    async click([x, y]: [number, number]) {
      pointer(0, x, y);
      await sleep(30);
      pointer(1, x, y);
      await sleep(30);
      pointer(0, x, y);
      await sleep(150);
    },
  };
}

export const KEYS = { enter: 0xff_0d, escape: 0xff_1b, backspace: 0xff_08 };

/** Where the elements of a page of the test site are on the screen. Those of its frames come first. */
export const placesIn = (words: string) => {
  const found = [...words.matchAll(/PLACES (\{.*?\})/gu)].at(-1)?.[1] ?? "{}";
  return z
    .record(z.string(), z.tuple([z.number(), z.number()]))
    .parse(JSON.parse(found.replaceAll("\\", "")));
};

/** The reference of the first element with this name in the text of a page. */
export const refOf = (words: string, name: string) =>
  new RegExp(`"${name}".*?\\[ref=(\\w+)\\]`, "u").exec(words)?.[1] ?? "none";

export const place = (places: Record<string, [number, number]>, name: string) => {
  const found = places[name];
  if (!found) {
    throw new Error("The page has no element " + name);
  }
  return found;
};
