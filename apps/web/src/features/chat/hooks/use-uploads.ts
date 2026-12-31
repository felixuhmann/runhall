import { FILE_LIMIT, FILE_SIZE_LIMIT } from "@company/shared";
import type { ThreadFile } from "@company/shared";
import { useEffect, useRef, useState } from "react";
import { sendFile } from "@/features/chat/api/mutations";
import { explain } from "@/lib/api/explain";

/** A file on its way to a message that is not sent yet. */
export type Upload = ThreadFile &
  (
    | { state: "uploading"; /** From 0 to 1. */ progress: number }
    | { state: "ready" }
    | { state: "failed"; why: string }
  );

export type Uploads = ReturnType<typeof useUploads>;

/** The browser and the server hold a file in memory while it is on its way. */
const AT_ONCE = 2;

/**
 * The files of the message that someone writes. They are uploaded as soon as they are chosen, two at
 * a time.
 */
export function useUploads(workspaceId: string) {
  const [files, setFiles] = useState<Array<Upload>>([]);
  const [problem, setProblem] = useState<string | null>(null);
  /** Those that are not uploaded yet, in order. One that has arrived is let go. */
  const pending = useRef(
    new Map<string, { file: File; state: "waiting" | "failed" | AbortController }>(),
  );
  useEffect(() => {
    const left = pending.current;
    return () => {
      const known = [...left.values()];
      left.clear();
      for (const { state } of known) {
        if (typeof state === "object") {
          state.abort();
        }
      }
    };
  }, []);

  const change = (id: string, news: (known: Upload) => Upload) => {
    setFiles((all) => all.map((it) => (it.id === id ? news(it) : it)));
  };

  const startNext = () => {
    const all = [...pending.current];
    const next = all.find(([, { state }]) => state === "waiting");
    if (next && all.filter(([, { state }]) => typeof state === "object").length < AT_ONCE) {
      const [id, { file }] = next;
      start(id, file);
      startNext();
    }
  };

  const start = (id: string, file: File) => {
    const request = new AbortController();
    pending.current.set(id, { file, state: request });
    sendFile(
      workspaceId,
      id,
      file,
      (progress) => {
        change(id, (known) => (known.state === "uploading" ? { ...known, progress } : known));
      },
      request.signal,
    ).then(
      (saved) => {
        pending.current.delete(id);
        change(id, () => ({ ...saved, state: "ready" }));
        startNext();
      },
      (error: unknown) => {
        // Not one that was removed.
        if (pending.current.has(id)) {
          pending.current.set(id, { file, state: "failed" });
        }
        change(id, (known) => ({ ...known, state: "failed", why: explain(error) }));
        startNext();
      },
    );
  };

  return {
    files,
    /** Why some of the chosen files were left out, or why the message cannot go yet. */
    problem,

    /** Says why a file cannot be added. */
    refuse: setProblem,

    /** Returns whether every file has arrived, and says so when one has not. */
    areReady: () => {
      const why = files.some(({ state }) => state === "uploading")
        ? "Your files are still uploading. Send this once they are done."
        : files.some(({ state }) => state === "failed")
          ? "A file was not uploaded. Try it again or remove it."
          : null;
      setProblem(why);
      return why === null;
    },

    add: (chosen: Array<File>) => {
      const free = FILE_LIMIT - files.length;
      const fitting = chosen.filter(({ size }) => size <= FILE_SIZE_LIMIT);
      const large = chosen.filter(({ size }) => size > FILE_SIZE_LIMIT);
      setProblem(
        [
          large.length > 0 &&
            `A file can have up to 25 MB, so ${large.map(({ name }) => name).join(", ")} was left out.`,
          fitting.length > free &&
            `A message can have up to ${FILE_LIMIT} files, so the last ones were left out.`,
        ]
          .filter((part) => part !== false)
          .join(" ") || null,
      );
      const added = fitting.slice(0, free).map((file) => ({ id: crypto.randomUUID(), file }));
      setFiles((all) => [
        ...all,
        ...added.map(({ id, file: { name, size } }) => ({
          id,
          name,
          size,
          state: "uploading" as const,
          progress: 0,
        })),
      ]);
      for (const { id, file } of added) {
        pending.current.set(id, { file, state: "waiting" });
      }
      startNext();
    },

    remove: (id: string) => {
      const known = pending.current.get(id);
      pending.current.delete(id);
      if (typeof known?.state === "object") {
        known.state.abort();
      }
      setProblem(null);
      setFiles((all) => all.filter((it) => it.id !== id));
    },

    /** The same ID again, so a file that arrived without an answer is not stored twice. */
    retry: (id: string) => {
      const known = pending.current.get(id);
      if (known) {
        setProblem(null);
        change(id, ({ name, size }) => ({ id, name, size, state: "uploading", progress: 0 }));
        pending.current.set(id, { file: known.file, state: "waiting" });
        startNext();
      }
    },

    /** Empties the message, and returns how to put its files back. */
    take: () => {
      const taken = files;
      setFiles([]);
      setProblem(null);
      return () => {
        setFiles((all) => [...taken, ...all]);
      };
    },
  };
}
