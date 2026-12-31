import { endpoints } from "@company/shared";
import type { ThreadFile } from "@company/shared";
import { CircleAlert, Download, File, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { Upload, Uploads } from "@/features/chat/hooks/use-uploads";
import { useShell } from "@/hooks/use-shell";
import { fillPath } from "@/lib/api/call";
import { formatSize } from "@/lib/format/numbers";

const chip =
  "flex max-w-full min-w-0 items-center gap-2 rounded-xl border bg-background px-2.5 py-1.5 text-sm leading-snug";

/** The files of a message that is being written, over its text. */
export function ChosenFiles({ uploads: { files, remove, retry } }: { uploads: Uploads }) {
  return files.length === 0 ? null : (
    <ul aria-label="Files" className="flex max-h-60 flex-wrap gap-1.5 overflow-y-auto px-3 pt-3">
      {files.map((file) => (
        <li key={file.id} className={chip}>
          {file.state === "uploading" ? (
            <Spinner aria-hidden className="size-4 shrink-0" />
          ) : file.state === "failed" ? (
            <CircleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
          ) : (
            <File aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          )}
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
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Upload ${file.name} again`}
              onClick={() => {
                retry(file.id);
              }}
            >
              <RotateCcw aria-hidden />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${file.name}`}
            onClick={() => {
              remove(file.id);
            }}
          >
            <X aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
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
            href={fillPath(endpoints.downloadFile.path, { workspaceId: workspace.id, fileId: id })}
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
