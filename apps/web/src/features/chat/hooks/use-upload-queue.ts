import type { ThreadFile } from "@company/shared";
import { useEffect, useRef } from "react";
import { sendFile } from "@/features/chat/api/mutations";

/** The browser and the server hold a file in memory while it is on its way. */
const AT_ONCE = 2;

/** Sends files two at a time, in the order in which they came. Leaving the message ends them. */
export function useUploadQueue(
  workspaceId: string,
  {
    onProgress,
    onSaved,
    onFailed,
  }: {
    onProgress: (id: string, progress: number) => void;
    onSaved: (id: string, saved: ThreadFile) => void;
    onFailed: (id: string, error: unknown) => void;
  },
) {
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
        onProgress(id, progress);
      },
      request.signal,
    ).then(
      (saved) => {
        pending.current.delete(id);
        onSaved(id, saved);
        startNext();
      },
      (error: unknown) => {
        // Not one that was removed.
        if (pending.current.has(id)) {
          pending.current.set(id, { file, state: "failed" });
        }
        onFailed(id, error);
        startNext();
      },
    );
  };

  return {
    add: (files: Array<{ id: string; file: File }>) => {
      for (const { id, file } of files) {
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
    },

    /** Returns the file unless it has arrived or was removed. */
    fileOf: (id: string) => pending.current.get(id)?.file,
  };
}
