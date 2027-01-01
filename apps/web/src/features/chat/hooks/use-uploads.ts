import { useState } from "react";
import { useUploadQueue } from "@/features/chat/hooks/use-upload-queue";
import { thoseThatFit, whyNotReady } from "@/features/chat/model/uploads";
import type { Upload } from "@/features/chat/model/uploads";
import { explain } from "@/lib/api/explain";

export type Uploads = ReturnType<typeof useUploads>;

/** The files of the message that someone writes. They are uploaded as soon as they are chosen. */
export function useUploads(workspaceId: string) {
  const [files, setFiles] = useState<Array<Upload>>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (id: string, news: (known: Upload) => Upload) => {
    setFiles((all) => all.map((it) => (it.id === id ? news(it) : it)));
  };
  const queue = useUploadQueue(workspaceId, {
    onProgress: (id, progress) => {
      change(id, (known) => (known.state === "uploading" ? { ...known, progress } : known));
    },
    onSaved: (id, saved) => {
      change(id, () => ({ ...saved, state: "ready" }));
    },
    onFailed: (id, error) => {
      change(id, (known) => ({ ...known, state: "failed", why: explain(error) }));
    },
  });

  return {
    files,
    /** Why some of the chosen files were left out, or why the message cannot go yet. */
    problem,

    /** Says why a file cannot be added. */
    refuse: setProblem,

    /** Returns whether every file has arrived, and says so when one has not. */
    areReady: () => {
      const why = whyNotReady(files);
      setProblem(why);
      return why === null;
    },

    add: (chosen: Array<File>) => {
      const { fitting, problem: why } = thoseThatFit(chosen, files.length);
      setProblem(why);
      const added = fitting.map((file) => ({ id: crypto.randomUUID(), file }));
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
      queue.add(added);
    },

    remove: (id: string) => {
      queue.remove(id);
      setProblem(null);
      setFiles((all) => all.filter((it) => it.id !== id));
    },

    /** The same ID again, so a file that arrived without an answer is not stored twice. */
    retry: (id: string) => {
      const file = queue.fileOf(id);
      if (file) {
        setProblem(null);
        change(id, ({ name, size }) => ({ id, name, size, state: "uploading", progress: 0 }));
        queue.add([{ id, file }]);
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
