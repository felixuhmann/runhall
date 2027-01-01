import { IMPORT_DAYS } from "@company/shared";
import { List, Merge } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Same } from "@/features/sales-import/model/sales-import";
import { quotedNames, whyTogether, inFull } from "@/features/sales-import/model/sales-import";

export function CompaniesTogether({ together }: { together: Array<Same> }) {
  const [isOpen, setIsOpen] = useState(false);
  const [first, ...others] = together;
  return first ? (
    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted px-4 py-3 text-sm">
      <Merge aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 basis-56 wrap-anywhere">
        <p>{quotedNames(first)} become one company</p>
        <p className="text-muted-foreground">
          {whyTogether(first)} You can undo the whole import for {IMPORT_DAYS} days.
        </p>
      </div>
      {others.length > 0 ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setIsOpen(true);
          }}
        >
          <List aria-hidden data-icon="inline-start" />
          Look at {inFull(others.length)} like this
        </Button>
      ) : null}
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-h-svh overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Names that become one company</DialogTitle>
            <DialogDescription>
              Leave the column with the website out to tell companies apart by their name only.
            </DialogDescription>
          </DialogHeader>
          <ul className="grid gap-3 text-sm">
            {together.map((same) => (
              <li key={same.names.join("\n")} className="wrap-anywhere">
                {quotedNames(same)}
                <span className="block text-xs text-muted-foreground">{whyTogether(same)}</span>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  ) : null;
}
