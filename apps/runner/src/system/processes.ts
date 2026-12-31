import { setTimeout as sleep } from "node:timers/promises";
import type { Host } from "./host.ts";

interface Process {
  pid: number;
  parent: number;
  group: number;
  /** Tells it from a later one that got the same number. */
  startedAt: string;
}

async function all({ run }: Host): Promise<Array<Process>> {
  const listed = (await run("ps", ["-axo", "pid=,ppid=,pgid=,lstart="])) ?? "";
  return listed.split("\n").flatMap((line) => {
    const [pid, parent, group, ...started] = line.trim().split(/\s+/u);
    return started.length > 0
      ? [
          {
            pid: Number(pid),
            parent: Number(parent),
            group: Number(group),
            startedAt: started.join(" "),
          },
        ]
      : [];
  });
}

/** A process with everything that it and those below it started. */
async function treeOf(host: Host, root: number): Promise<Array<Process>> {
  const now = await all(host);
  const found = now.filter(({ pid }) => pid === root);
  for (const { pid } of found) {
    found.push(...now.filter(({ parent }) => parent === pid));
  }
  return found;
}

/**
 * Ends those of `noted` that are still there, each with its group. The first one goes first. A group
 * can outlive the command that led it, and until then no other process gets its number.
 */
async function endAll(host: Host, noted: Array<Process>): Promise<void> {
  const list = await all(host);
  const now = new Map(list.map((it) => [it.pid, it]));
  const groups = new Set(list.map(({ group }) => group));
  for (const { pid, group, startedAt } of noted) {
    const found = now.get(pid);
    if (found ? found.startedAt === startedAt : group === pid && groups.has(pid)) {
      try {
        // Only the leader of a group stands for all of it.
        process.kill(group === pid ? -pid : pid, "SIGKILL");
      } catch {
        // It ended by itself.
      }
    }
  }
}

/**
 * What the commands below `root` started. One that has ended is no longer the parent of what it left
 * behind, so this has to look while they run.
 */
export function startedBy(host: Host, root: () => number | undefined) {
  const started = new Map<number, Process>();
  const note = async () => {
    const pid = root();
    for (const it of pid ? await treeOf(host, pid) : []) {
      started.set(it.pid, it);
    }
  };
  return {
    note,
    /** Looks often at first, because most commands are short. */
    follow: async (isOver: () => boolean) => {
      for (let wait = 25; !isOver(); wait *= 1.5) {
        await note();
        await sleep(Math.min(wait, 2000), undefined, { ref: false });
      }
    },
    end: () => endAll(host, [...started.values()]),
  };
}
export type Processes = ReturnType<typeof startedBy>;
