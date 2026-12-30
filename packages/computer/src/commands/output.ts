import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync, rmSync, writeSync } from "node:fs";
import { Socket } from "node:net";
import { giveToAgent } from "../agent.ts";

const LIMIT = 100 * 1024 ** 2;
/** The most that Linux keeps in the pipe of a program without special rights. */
const PIPE = 1024 ** 2;

/**
 * A pipe into the log. Programs that write to a file directly could fill the disk before anyone looks,
 * also from the background after their command has ended. At the limit the pipe closes, which ends
 * everything that still writes into it.
 *
 * It is a named pipe, because Node would make a socket, which programs cannot open as `/dev/stdout`.
 */
export function openOutput(
  path: string,
  onFull: (because: "too_much_output" | "disk_full") => void,
) {
  const pipe = "/run/runhall/" + randomUUID();
  execFileSync("mkfifo", [pipe]);
  giveToAgent(pipe);
  const source = openSync(pipe, constants.O_RDONLY | constants.O_NONBLOCK);
  const input = openSync(pipe, "w");
  rmSync(pipe);

  const log = openSync(path, "a");
  const reader = new Socket({ fd: source, readable: true, writable: false });
  let size = fstatSync(log).size;
  const close = (because: Parameters<typeof onFull>[0]) => {
    reader.destroy();
    onFull(because);
  };
  const keep = (data: Buffer) => {
    try {
      size += writeSync(log, data.subarray(0, LIMIT - size));
    } catch (error) {
      console.error(error);
      close("disk_full");
      return;
    }
    if (size >= LIMIT) {
      close("too_much_output");
    }
  };
  reader
    .on("data", keep)
    .on("error", console.error)
    .on("close", () => closeSync(log));

  return {
    input,
    /** Takes what is in the pipe now. Programs in the background may keep it open much longer. */
    drain() {
      const part = Buffer.alloc(64 * 1024);
      for (let taken = 0; taken < PIPE && !reader.destroyed;) {
        const length = readNow(source, part);
        if (length === 0) {
          return;
        }
        taken += length;
        keep(part.subarray(0, length));
      }
    },
  };
}

/** An empty pipe with a writer fails with EAGAIN. */
function readNow(file: number, part: Buffer) {
  try {
    return readSync(file, part);
  } catch {
    return 0;
  }
}
