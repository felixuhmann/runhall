import { spawn } from "node:child_process";

// Runs the real Codex, which is its first argument, and passes on what it says in batches, so that an
// answer and what follows it always arrive together.
const [program = "", ...args] = process.argv.slice(2);
const codex = spawn(program, args, { stdio: ["inherit", "pipe", "inherit"] });
let waiting = "";
const pass = () => {
  process.stdout.write(waiting);
  waiting = "";
};
codex.stdout.setEncoding("utf8").on("data", (more: string) => (waiting += more));
const timer = setInterval(pass, 200);
codex.on("close", () => {
  clearInterval(timer);
  pass();
});
