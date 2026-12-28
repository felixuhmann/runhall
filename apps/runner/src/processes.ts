import type { Host } from "./host.ts";

export interface Process {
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
export async function treeOf(host: Host, root: number): Promise<Array<Process>> {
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
export async function endAll(host: Host, noted: Array<Process>): Promise<void> {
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
