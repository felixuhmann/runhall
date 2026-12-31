import type { SkillUpdate as Update } from "@company/shared";
import { Badge } from "@/components/ui/badge";
import { lineDiff, nearChanges } from "@/lib/line-diff";

const marks = { same: " ", added: "+", removed: "−" } as const;
const lineClass = {
  same: "text-muted-foreground",
  added: "bg-line-added/15",
  removed: "bg-line-removed/15",
} as const;

/** The lines that one text lost and got. Also for what an agent learned. */
export function ChangedFile({
  file: { path, isScript, before, after },
}: {
  file: Update["files"][number];
}) {
  const isText = before?.text !== null && after?.text !== null;
  return (
    <section aria-label={path} className="grid grid-cols-1 gap-2">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium wrap-anywhere">
        {path}
        {isScript ? <Badge variant="outline">Script</Badge> : null}
        {before ? null : <Badge variant="secondary">New</Badge>}
        {after ? null : <Badge variant="secondary">Removed</Badge>}
        {before && after && before.isExecutable !== after.isExecutable ? (
          <Badge variant="secondary">
            {after.isExecutable ? "Now executable" : "No longer executable"}
          </Badge>
        ) : null}
      </h3>
      {isText ? (
        <div className="max-h-96 overflow-auto rounded-lg border py-2 text-xs">
          {nearChanges(lineDiff(before?.text ?? "", after?.text ?? "")).map((line, index) =>
            typeof line === "number" ? (
              <p key={index} className="px-3 py-1 text-muted-foreground">
                {line === 1 ? "1 line stays the same" : `${line} lines stay the same`}
              </p>
            ) : (
              <pre
                key={index}
                className={`px-3 font-mono wrap-anywhere whitespace-pre-wrap ${lineClass[line.kind]}`}
              >
                {marks[line.kind]} {line.text}
              </pre>
            ),
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          This file is not text, so its changes cannot be shown.
        </p>
      )}
    </section>
  );
}
