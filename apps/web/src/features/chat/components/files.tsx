import type { ThreadFile } from "@company/shared";
import { CircleAlert, Download, File, RotateCcw, X } from "lucide-react";
import { IconButton } from "@/components/common/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { fileAddress } from "@/features/chat/api/queries";
import type { Uploads } from "@/features/chat/hooks/use-uploads";
import type { Upload } from "@/features/chat/model/uploads";
import { useShell } from "@/hooks/use-shell";
import { formatSize } from "@/lib/format/numbers";

const chip =
  "flex max-w-full min-w-0 items-center gap-2 rounded-xl border bg-background px-2.5 py-1.5 text-sm leading-snug";

/** The files of a message that is being written, over its text. */
export function ChosenFiles({ uploads: { files, remove, retry } }: { uploads: Uploads }) {
  return files.length === 0 ? null : (
    <ul aria-label="Files" className="flex max-h-60 flex-wrap gap-1.5 overflow-y-auto px-3 pt-3">
      {files.map((file) => (
        <li key={file.id} className={chip}>
          <StateIcon state={file.state} />
          <span className="grid min-w-0">
            <span className="max-w-56 truncate" title={file.name}>
              {file.name}
            </span>
            <span
              role={file.state === "failed" ? "alert" : undefined}
              className={`text-xs ${file.state === "failed" ? "text-destructive" : "text-muted-foreground"}`}
            >
              {stateOf(file)}
            </span>
          </span>
          {file.state === "failed" ? (
            <IconButton
              type="button"
              size="icon-xs"
              label={`Upload ${file.name} again`}
              onClick={() => {
                retry(file.id);
              }}
            >
              <RotateCcw aria-hidden />
            </IconButton>
          ) : null}
          <IconButton
            type="button"
            size="icon-xs"
            label={`Remove ${file.name}`}
            onClick={() => {
              remove(file.id);
            }}
          >
            <X aria-hidden />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}

function StateIcon({ state }: Pick<Upload, "state">) {
  switch (state) {
    case "uploading":
      return <Spinner aria-hidden className="size-4 shrink-0" />;
    case "failed":
      return <CircleAlert aria-hidden className="size-4 shrink-0 text-destructive" />;
    case "ready":
      return <File aria-hidden className="size-4 shrink-0 text-muted-foreground" />;
  }
}

function stateOf(file: Upload): string {
  switch (file.state) {
    case "uploading":
      return `Uploading, ${Math.floor(file.progress * 100)}%`;
    case "failed":
      return file.why;
    case "ready":
      return formatSize(file.size);
  }
}

/** The files that came with a message or an answer. Each one is a download. */
export function SentFiles({ files, isMine }: { files: Array<ThreadFile>; isMine: boolean }) {
  const { workspace } = useShell();
  return files.length === 0 ? null : (
    <ul
      aria-label="Files"
      className={`flex max-w-[85%] flex-wrap gap-1.5 sm:max-w-[70%] ${isMine ? "justify-end" : ""}`}
    >
      {files.map(({ id, name, size }) => (
        <li key={id} className="max-w-full min-w-0">
          <a
            href={fileAddress(workspace.id, id)}
            download={name}
            aria-label={`Download ${name}`}
            className={`${chip} outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50`}
          >
            <File aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate" title={name}>
              {name}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{formatSize(size)}</span>
            <Download aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </a>
        </li>
      ))}
    </ul>
  );
}
