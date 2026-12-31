import { once } from "node:events";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, vi } from "vite-plus/test";
import { defaultLimits } from "../src/container.ts";
import { command as commandAnswer, status } from "../src/contract.ts";
import { NEXT_IMAGE } from "./docker-setup.ts";
import { test } from "./harness.ts";
import type { Computer } from "./harness.ts";

/** Reads a command from its start to its end, as a caller does. */
async function readAll(computer: Computer, run: string, id: string) {
  let words = "";
  let largest = 0;
  let next = 0;
  let part;
  do {
    part = await computer.read(run, id, `after=${next}&wait=10`);
    words += part.output;
    largest = Math.max(largest, Buffer.byteLength(part.output));
    next = part.next;
  } while (part.state.state === "running" || next < part.size);
  return { words, largest, state: part.state };
}

describe.concurrent("commands and files", () => {
  test("a computer reaches the internet, but no private network and no server beside it", async ({
    createComputer,
  }) => {
    const local = createServer((_, response) => response.end("reached")).listen(0, "0.0.0.0");
    await once(local, "listening");
    const address = local.address();
    const port = typeof address === "object" ? address?.port : null;
    const own = Object.values(networkInterfaces())
      .flat()
      .flatMap((address) =>
        address?.family === "IPv4" && !address.internal ? address.address : [],
      );
    const neighbour = await createComputer();
    await neighbour.startSite();
    const computer = await createComputer({ closedAddresses: own });
    const reach = async (address: string) =>
      (await computer.run(`curl -sS -m 5 -o /dev/null -w '%{http_code}' ${address}`)).state;

    const gateway = (await computer.run("ip route 2>/dev/null || cat /proc/net/route")).output;
    expect(gateway).not.toBe("");
    const refused = [
      "http://host.docker.internal:" + port,
      ...own.map((address) => `http://${address}:${port}`),
      `http://${neighbour.name}:8000`,
      `http://${neighbour.name}:4400/status`,
      "http://169.254.169.254/latest/meta-data",
    ];
    const answers = await Promise.all(refused.map(reach));
    expect(answers.map((state) => state.state === "ended" && state.exitCode !== 0)).toEqual(
      refused.map(() => true),
    );
    expect(await reach("https://example.com")).toMatchObject({ state: "ended", exitCode: 0 });

    const opened = await computer.run("sudo iptables -F; sudo ip6tables -F; id -un; sudo id -un");
    expect(opened.output).toMatch(/Permission denied[\s\S]*agent\nroot\n$/u);
    expect(await reach("http://host.docker.internal:" + port)).not.toMatchObject({ exitCode: 0 });
    local.close();
  });

  test("only the key opens it, and no program of the agent is given it", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const { output } = await computer.run("env; sudo env");
    expect(output).toContain("HOME=/home/agent");
    expect(output).not.toContain(computer.key);
    expect(output).not.toContain("COMPUTER_KEY");
    const inside = await computer.run("curl -s -w '%{http_code}' localhost:4400/status");
    expect(inside.output).toBe("401");
  });

  test("its limits hold inside", async ({ createComputer }) => {
    const computer = await createComputer();
    const { output } = await computer.run(
      "cd /sys/fs/cgroup && cat cpu.max memory.max memory.swap.max pids.max; df --block-size=1 --output=size /dev/shm | tail -1",
    );
    const [quota = 0, period, ...rest] = output.trim().split(/\s+/u).map(Number);
    const { processors, memory, processes, sharedMemory } = defaultLimits;
    expect([quota / (period ?? 0), ...rest]).toEqual([
      processors,
      memory,
      0,
      processes,
      sharedMemory,
    ]);
  });

  test("a command is started once, continues without a listener and is read by offset", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const command = "echo started >> count; echo Grüße; sleep 1; cat count; exit 3";
    await computer.start("run", "call_1", command);
    await Promise.all([1, 2, 3].map(() => computer.start("run", "call_1", command)));
    const { words, state } = await readAll(computer, "run", "call_1");
    expect(state).toMatchObject({ state: "ended", exitCode: 3 });
    expect(words).toBe("Grüße\nstarted\n");

    const again = commandAnswer.parse(
      await (await computer.start("run", "call_1", command)).json(),
    );
    expect(again.state).toEqual(state);
    expect((await computer.run("cat count")).output).toBe("started\n");
    expect((await computer.call("GET", "/runs/run/commands/other")).status).toBe(404);
  });

  test("output is read in parts of 64 KB that never cut a character", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    await computer.start("run", "long", "printf x; printf '€%.0s' $(seq 60000)");
    const long = await readAll(computer, "run", "long");
    expect(long.words).toBe("x" + "€".repeat(60_000));
    expect(long.largest).toBeLessThanOrEqual(64 * 1024);

    const halves = String.raw`printf '\342'; sleep 1; printf '\202\254'; sleep 1; printf '\342'`;
    await computer.start("run", "halves", halves);
    expect((await readAll(computer, "run", "halves")).words).toBe("€\uFFFD");
  });

  test("a stop also holds for a command that is still on its way", async ({ createComputer }) => {
    const computer = await createComputer();
    await computer.call("GET", "/status");
    const parts: [string, string] = ['{"command":"touch ~/late",', '"folder":"."}'];
    for (const [run, stop] of [
      ["one", "/runs/one"],
      ["two", "/runs/two/commands/a"],
    ]) {
      const stopped = Promise.withResolvers<void>();
      const late = computer.sendSlowly(`/runs/${run}/commands/a`, parts, stopped.promise);
      await sleep(200);
      expect((await computer.call("DELETE", stop ?? "")).status).toBe(204);
      stopped.resolve();
      expect((await late).status).toBe(200);
      const { state } = await readAll(computer, run ?? "", "a");
      expect(state).toMatchObject({ state: "stopped", because: "asked" });
    }
    expect((await computer.run("ls ~/late")).output).toContain("No such file");
    const click = { action: "click", x: 600, y: 400, button: "left", times: 1 } as const;
    expect((await computer.useScreen("one", click)).status).toBe(422);
  });

  test("a command that removes its own records is still known, and the computer goes on", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    await computer.start("other", "a", "sleep 4; echo unharmed");
    const command = "rm -rf ~/.runhall; sleep 1; echo once >> ~/count";
    await computer.start("run", "a", command);
    await sleep(2000);
    await computer.start("run", "a", command);
    expect(await computer.read("run", "a", "wait=5")).toMatchObject({ state: { state: "ended" } });
    expect((await computer.run("cat ~/count")).output).toBe("once\n");
    expect((await readAll(computer, "other", "a")).state).toMatchObject({ exitCode: 0 });
  });

  test("a result that cannot be written is still known, and one that cannot be read is not", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const command = "echo once >> ~/count; sleep 3";
    const answer = await computer.start("run", "a", command);
    const { log } = commandAnswer.parse(await answer.json());
    await computer.run(`mkdir ${log.replace(/log$/u, "json")}`);
    await computer.start("run", "b", command);
    await Promise.all(["a", "b"].map((id) => readAll(computer, "run", id)));
    await computer.run(`sudo truncate -s 0 ${log.replace(/a\.log$/u, "b.json")}`);
    for (const [id, state] of Object.entries({ a: "ended", b: "interrupted" })) {
      expect((await computer.start("run", id, command)).status).toBe(200);
      expect((await computer.read("run", id)).state).toMatchObject({ state });
    }
    expect((await computer.run("cat ~/count")).output).toBe("once\nonce\n");
  });

  test("the longest IDs work", async ({ createComputer }) => {
    const computer = await createComputer();
    const [run, id] = ["r".repeat(100), "c".repeat(200)];
    expect((await computer.start(run, id, "echo works")).status).toBe(200);
    expect((await readAll(computer, run, id)).words).toBe("works\n");
  });

  test("the end of a long output is there, and a program in the background does not hold the command", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const long = await computer.run("seq 1 1000000; echo ERROR");
    expect(long.output).toMatch(/999999\n1000000\nERROR\n$/u);
    const background = await computer.run("sleep 300 & echo done");
    expect(background).toMatchObject({ output: "done\n", state: { exitCode: 0 } });
  });

  test("output ends at 100 MB, however fast it comes and also from the background", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const limit = 100 * 1024 ** 2;
    for (const command of ["yes", "head -c 150M /dev/zero"]) {
      expect((await computer.run(command)).state).toMatchObject({
        state: "stopped",
        because: "too_much_output",
      });
    }
    const answer = await computer.start("run", "a", "yes &");
    const { log } = commandAnswer.parse(await answer.json());
    await vi.waitFor(
      async () => expect((await computer.run("pgrep -xc yes")).output).toBe("0\n"),
      10_000,
    );
    const sizes = await computer.run(`stat -c %s ${dirname(log)}/../*/*.log | sort -n | tail -1`);
    expect(Number(sizes.output)).toBe(limit);
  });

  test("a full disk ends what writes too much, says so, and is free again after deleting", async ({
    createComputer,
  }) => {
    const computer = await createComputer({ homeMegabytes: 20 });
    const fill = await computer.run("head -c 40M /dev/zero > big; echo $?; echo more");
    expect(fill.state).toMatchObject({ state: "stopped", because: "disk_full" });
    const upload = await computer.call("PUT", "/files?path=a&overwrite=true", Buffer.alloc(9000));
    expect(upload.status).toBe(422);
    expect(await upload.json()).toMatchObject({ message: expect.stringContaining("is full") });
    expect((await computer.run("rm big")).state).toMatchObject({ state: "ended", exitCode: 0 });
    expect((await computer.run("echo works")).output).toBe("works\n");
  });

  test("stopping a run ends all it started, also with sudo and in other sessions, and no other run", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const programs =
      "sleep 1001 & setsid sleep 1002 & sudo sleep 1003 & sudo setsid sleep 1004 & (setsid nohup sleep 1005 &) ; sudo -u nobody sleep 1009 & sudo runuser -u daemon -- sleep 1010 & ";
    await computer.start("stopped", "a", programs + "sleep 1006");
    await computer.start("stopped", "left-behind", "setsid sleep 1007 &");
    await computer.start("stopped", "without-environment", "env -i sleep 1008");
    await computer.start("other", "a", "sleep 2001");
    const count = async (what: string) =>
      Number((await computer.run(`pgrep -xfc 'sleep ${what}'`)).output);
    const all = "10(0[1-9]|10)";
    await vi.waitFor(async () => expect(await count(all)).toBe(10), 5000);

    expect((await computer.call("DELETE", "/runs/stopped")).status).toBe(204);
    expect(await count(all)).toBe(0);
    expect(await count("2001")).toBe(1);
    expect((await computer.read("stopped", "a")).state).toMatchObject({
      state: "stopped",
      because: "asked",
    });
    expect((await computer.read("other", "a")).state).toEqual({ state: "running" });

    await computer.call("DELETE", "/runs/other/commands/a");
    expect(await count("2001")).toBe(0);
  });

  test("a stop of the computer interrupts a command, and it is not started again", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    await computer.start("run", "a", "echo once >> ~/count; echo begun; sleep 300");
    await computer.read("run", "a", "after=0&wait=10");
    await computer.stop();
    await computer.start("run", "a", "echo once >> ~/count; echo begun; sleep 300");
    expect(await computer.read("run", "a")).toMatchObject({
      state: { state: "interrupted" },
      output: "begun\n",
    });
    expect((await computer.run("cat ~/count")).output).toBe("once\n");
  });

  test("files and the setup survive sleep and a new image, and results stay known", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const setup = "sudo sh -c 'echo installed > /usr/local/share/tool'; echo ran >> ~/setups";
    await computer.call("PUT", "/files?path=setup.sh&overwrite=true", Buffer.from(setup));
    await computer.call(
      "PUT",
      "/files?path=threads/a/note.txt&overwrite=true",
      Buffer.from("kept"),
    );
    await computer.start("run", "a", "echo result");
    await computer.read("run", "a", "wait=10");
    await computer.goToSleep();
    await computer.sleeps();
    await computer.replaceContainer(NEXT_IMAGE);

    const { output } = await computer.run(
      "cat ~/threads/a/note.txt /usr/local/share/tool ~/setups",
    );
    expect(output).toBe("keptinstalled\nran\n");
    expect(await computer.read("run", "a", "after=0")).toMatchObject({
      state: { state: "ended", exitCode: 0 },
      output: "result\n",
    });
    await computer.stop();
    expect((await computer.run("cat ~/setups")).output).toBe("ran\n");
  });

  test("a failed setup shows in the next command, which runs all the same", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    await computer.call(
      "PUT",
      "/files?path=setup.sh&overwrite=true",
      Buffer.from("echo no such package; exit 1"),
    );
    await computer.stop();
    const { output, state } = await computer.run("echo works");
    expect(output).toMatch(/setup\.sh failed[\s\S]*no such package\n+works\n$/u);
    expect(state).toMatchObject({ exitCode: 0 });
  });

  test("the home size is measured once per wake without taking the setup warning", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const home = async () =>
      status.parse(await (await computer.call("GET", "/status")).json()).homeBytes;
    const measured = () =>
      vi.waitFor(async () => {
        const bytes = await home();
        if (bytes === null) {
          throw new Error("The measurement is still running.");
        }
        return bytes;
      }, 5000);
    const before = await measured();
    expect(before).toBeGreaterThan(0);
    const size = 2_000_000;
    await computer.call("PUT", "/files?path=large&overwrite=true", Buffer.alloc(size));
    await computer.call(
      "PUT",
      "/files?path=setup.sh&overwrite=true",
      Buffer.from("echo broken; exit 1"),
    );
    expect(await home()).toBe(before);
    await computer.stop();
    expect(await measured()).toBeGreaterThanOrEqual(before + size);
    expect((await computer.run("echo works")).output).toMatch(
      /setup\.sh failed[\s\S]*broken\n+works\n$/u,
    );
  });

  test("a refused overwrite and a successful upload give the same answer when repeated", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const path = "/files?path=threads/a/shared";
    const write = (value: string) =>
      computer.call("PUT", path + "&overwrite=false", Buffer.from(value));
    const values = ["blue", "pink"];
    expect((await computer.call("PUT", path, Buffer.from("missing choice"))).status).toBe(400);
    const answers = await Promise.all(values.map(write));
    expect(answers.map((answer) => answer.status).toSorted((a, b) => a - b)).toEqual([204, 409]);
    const winner = answers.findIndex((answer) => answer.ok);
    const conflict = { reason: "exists", message: expect.stringContaining("already exists") };
    for (const [index, value] of values.entries()) {
      const repeated = await write(value);
      expect(repeated.status).toBe(answers[index]?.status);
      if (index !== winner) {
        expect(await answers[index]?.json()).toMatchObject(conflict);
        expect(await repeated.json()).toMatchObject(conflict);
      }
    }
    expect(await (await computer.call("GET", path)).text()).toBe(values[winner]);
    expect((await computer.call("PUT", path + "&overwrite=true", Buffer.from("new"))).status).toBe(
      204,
    );
    expect(await (await computer.call("GET", path)).text()).toBe("new");
  });

  test("files go in and out unchanged and belong to the agent", async ({ createComputer }) => {
    const computer = await createComputer();
    const bytes = Buffer.from(Uint8Array.from({ length: 3_000_000 }, (_, index) => index * 7));
    const path = "/files?path=" + encodeURIComponent("threads/a/Übersicht 1.bin");
    expect((await computer.call("PUT", path + "&overwrite=true", bytes)).status).toBe(204);
    const back = await computer.call("GET", path);
    expect(Buffer.from(await back.arrayBuffer()).equals(bytes)).toBe(true);
    const owners = await computer.run(
      "stat -c %U ~/threads ~/threads/a ~/threads/a/*; ls ~/threads/a",
    );
    expect(owners.output).toBe("agent\nagent\nagent\nÜbersicht 1.bin\n");
    const folder = await computer.call("GET", "/files?path=threads");
    expect([folder.status, await folder.text()]).toEqual([400, expect.stringContaining("folder")]);
    expect((await computer.call("GET", "/files?path=nothing")).status).toBe(404);
    expect((await computer.call("PUT", "/files?path=/tmp/a&overwrite=true", bytes)).status).toBe(
      400,
    );
  });

  test("a folder arrives whole with its executable files, and a copy that is there stays", async ({
    createComputer,
  }) => {
    const computer = await createComputer();
    const { state } = await computer.run(
      "mkdir -p ~/made/count/scripts && cd ~/made && echo Zählt > count/Übersicht.md && printf '#!/bin/sh\necho 3\n' > count/scripts/count.sh && chmod +x count/scripts/count.sh && zip -qr ../count.zip count",
    );
    expect(state).toMatchObject({ state: "ended", exitCode: 0 });
    const zip = Buffer.from(
      await (await computer.call("GET", "/files?path=count.zip")).arrayBuffer(),
    );
    const put = async (path: string, bytes = zip) =>
      (await computer.call("PUT", "/folders?path=" + path, bytes)).status;
    const target = "threads/a/skills/one";
    expect(await Promise.all([put(target), put(target)])).toEqual([204, 204]);
    const look = `cd ~/${target}/count && ./scripts/count.sh && cat Übersicht.md && stat -c %U ~/${target} . scripts/count.sh`;
    expect((await computer.run(look)).output).toBe("3\nZählt\nagent\nagent\nagent\n");

    await computer.run(`echo changed > ~/${target}/count/Übersicht.md`);
    expect(await put(target)).toBe(204);
    expect((await computer.run(`cat ~/${target}/count/*.md; ls -A ~/${target}`)).output).toBe(
      "changed\ncount\n",
    );

    expect(await put("threads/a/skills/two", zip.subarray(0, zip.length / 2))).toBe(422);
    expect(await put("/tmp/two")).toBe(400);
    expect((await computer.run("ls -A ~/threads/a/skills ~/.runhall/uploads")).output).toBe(
      "/home/agent/.runhall/uploads:\n\n/home/agent/threads/a/skills:\none\n",
    );
  });

  test("an upload that a crash cuts off leaves nothing behind", async ({ createComputer }) => {
    const computer = await createComputer();
    await computer.run("mkdir -p ~/threads/a");
    const crashed = Promise.withResolvers<void>();
    const upload = computer
      .sendSlowly(
        "/files?path=threads/a/big&overwrite=true",
        ["x".repeat(100_000), ""],
        crashed.promise,
      )
      .catch(() => null);
    const find = "find ~ -size +90k -size -110k";
    await vi.waitFor(async () => expect((await computer.run(find)).output).not.toBe(""), 5000);
    await computer.kill();
    crashed.resolve();
    await upload;
    expect((await computer.run(find + "; ls -A ~/threads/a")).output).toBe("");
  });
});
