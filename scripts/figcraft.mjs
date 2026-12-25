// The FigCraft MCP server for agents, on stdio. Works in the open FigCraft window, so people see
// each change, and starts FigCraft on this checkout's design file when it is closed. macOS only.
import { execFileSync, spawn } from "node:child_process";
import { connect } from "node:net";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const PORT = 53_331;
const design = join(import.meta.dirname, "../design");

const isOpen = () =>
  new Promise((resolve) => {
    const socket = connect(PORT, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => {
      resolve(false);
    });
  });

if (!(await isOpen())) {
  const roots = ["--automation-read-root", design, "--automation-write-root", design];
  const file = join(design, "Runhall.figcraft");
  execFileSync("open", ["-a", "FigCraft", "--args", "--control", String(PORT), ...roots, file]);
  const deadline = Date.now() + 20_000;
  while (!(await isOpen())) {
    if (Date.now() > deadline) {
      throw new Error("FigCraft is open without agent access. Save, quit it and try again.");
    }
    await wait(250);
  }
}

const cli = "/Applications/FigCraft.app/Contents/MacOS/figcraft-cli";
const server = spawn(cli, ["mcp", "--attach", String(PORT)], { stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.kill(signal));
}
server.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
