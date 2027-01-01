import type { SharePreview } from "@company/shared";
import { File } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { writerIn } from "@/features/chat/model/messages";
import { decideAll, isIncluded, isUndecided, publishedIn } from "@/features/threads/model/sharing";
import type { Decisions } from "@/features/threads/model/sharing";
import { formatSize } from "@/lib/format/numbers";
import { formatInstant } from "@/lib/format/time";

export function Messages({
  preview,
  decisions,
  files,
  isFixed,
  onDecide,
  onFiles,
}: {
  preview: SharePreview;
  decisions: Decisions;
  files: ReadonlySet<string>;
  isFixed: boolean;
  onDecide: (decisions: Decisions) => void;
  onFiles: (files: ReadonlySet<string>) => void;
}) {
  const { messages, names } = preview;
  const count = publishedIn(preview, decisions, files).length;
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-auto">
          {count} of {messages.length} {messages.length === 1 ? "message" : "messages"}
        </p>
        {[
          { label: "Include all", isAll: true },
          { label: "Leave out all", isAll: false },
        ].map(({ label, isAll }) => (
          <Button
            key={label}
            type="button"
            variant="outline"
            size="sm"
            disabled={isFixed}
            onClick={() => {
              onDecide(decideAll(messages, isAll));
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <ul aria-label="Messages" className="divide-y rounded-lg border">
        {messages.map((message) => (
          <MessageRow
            key={message.position}
            message={message}
            writer={writerIn(names, message)}
            isIncluded={isIncluded(decisions, message)}
            isNew={isUndecided(decisions, message)}
            files={files}
            isFixed={isFixed}
            onInclude={(isAlong) => {
              const { position, text } = message;
              onDecide(new Map(decisions).set(position, { text, isIncluded: isAlong }));
            }}
            onFile={(id, isAlong) => {
              const next = new Set(files);
              if (isAlong) {
                next.add(id);
              } else {
                next.delete(id);
              }
              onFiles(next);
            }}
          />
        ))}
      </ul>
    </div>
  );
}

/** Three lines are about this long in the narrowest dialog. A shorter text is always whole. */
const SHORT = 110;

function MessageRow({
  message: { text, at, files: offered, linksRemoved },
  writer,
  isIncluded: isAlong,
  isNew,
  files,
  isFixed,
  onInclude,
  onFile,
}: {
  message: SharePreview["messages"][number];
  writer: string;
  isIncluded: boolean;
  /** Whether nobody has decided about it as it is now. */
  isNew: boolean;
  files: ReadonlySet<string>;
  isFixed: boolean;
  onInclude: (isIncluded: boolean) => void;
  onFile: (id: string, isIncluded: boolean) => void;
}) {
  const [isWhole, setIsWhole] = useState(false);
  const isLong = text.length > SHORT || text.split("\n").length > 3;
  return (
    <li className="grid min-w-0 gap-1.5 p-3">
      <label className="flex items-start gap-2.5">
        <Checkbox
          checked={isAlong}
          disabled={isFixed}
          onCheckedChange={onInclude}
          className="mt-0.5"
        />
        <span className="min-w-0 flex-1 wrap-anywhere">
          <span className="font-medium">{writer}</span>
          <span className="text-muted-foreground"> · {formatInstant(at)}</span>
        </span>
        {isNew ? <Badge variant="outline">New or changed</Badge> : null}
      </label>
      <div className="grid min-w-0 justify-items-start gap-1.5 pl-6.5">
        {text === "" ? null : (
          <p
            className={`wrap-anywhere whitespace-pre-wrap ${isLong && !isWhole ? "line-clamp-3" : ""} ${isAlong ? "" : "text-muted-foreground"}`}
          >
            {text}
          </p>
        )}
        {isLong ? (
          <Button
            type="button"
            variant="link"
            size="xs"
            className="px-0"
            aria-expanded={isWhole}
            onClick={() => {
              setIsWhole(!isWhole);
            }}
          >
            {isWhole ? "Show less" : "Show all"}
          </Button>
        ) : null}
        {linksRemoved > 0 ? (
          <p className="text-xs text-muted-foreground">
            {linksRemoved === 1 ? "1 link removed" : `${linksRemoved} links removed`}
          </p>
        ) : null}
        {offered.map(({ id, name, size }) => (
          <label key={id} className="flex max-w-full items-center gap-2.5">
            <Checkbox
              checked={isAlong && files.has(id)}
              disabled={isFixed || !isAlong}
              onCheckedChange={(isChecked) => {
                onFile(id, isChecked);
              }}
            />
            <File aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 wrap-anywhere">{name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{formatSize(size)}</span>
          </label>
        ))}
      </div>
    </li>
  );
}
