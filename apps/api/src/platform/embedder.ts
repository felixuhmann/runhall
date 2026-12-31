import { Worker } from "node:worker_threads";

type Embedded = Awaited<ReturnType<Embed>>;
interface Waiting {
  resolve: (embedded: Embedded) => void;
  reject: (error: unknown) => void;
}

/**
 * Runs the model for search in a thread of its own, on the processor, because a long text keeps a
 * thread busy for many milliseconds. It starts with the first text, and again after it broke.
 */
export function openEmbedder(folder: string): Embed {
  let thread: Worker | undefined;
  let last = 0;
  const waiting = new Map<number, Waiting>();
  const start = () => {
    const started = new Worker(new URL("./embedder-thread.ts", import.meta.url), {
      workerData: folder,
    });
    started.on(
      "message",
      ({ id, embedded, error }: { id: number; embedded?: Embedded; error?: unknown }) => {
        const asker = waiting.get(id);
        waiting.delete(id);
        if (waiting.size === 0) {
          started.unref();
        }
        if (embedded) {
          asker?.resolve(embedded);
        } else {
          asker?.reject(error);
        }
      },
    );
    started.on("error", (error) => {
      thread = undefined;
      for (const { reject } of waiting.values()) {
        reject(error);
      }
      waiting.clear();
    });
    return started;
  };
  return (text) =>
    new Promise((resolve, reject) => {
      thread ??= start();
      last += 1;
      waiting.set(last, { resolve, reject });
      // The process must not end while it waits, and may when nobody does.
      thread.ref();
      thread.postMessage({ id: last, text });
    });
}

/** Turns a text into a vector of length 1. Texts that say the same have similar ones. */
export type Embed = (text: string) => Promise<{ meaning: Array<number>; isReadable: boolean }>;
