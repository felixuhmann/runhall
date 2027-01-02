import type { UseMutationResult } from "@tanstack/react-query";
import { ChevronRight, History } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Item, ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** One version in the list of an agent or a skill. It opens to show `children`. */
export function VersionItem({
  number,
  isCurrent,
  about,
  show,
  restore,
  children,
}: {
  number: number;
  isCurrent: boolean;
  /** Who made it and when, below its number. */
  about: ReactNode;
  /** The button that opens it. */
  show: { text: string; label: string };
  /** Null when it cannot come back. */
  restore: Pick<
    UseMutationResult<{ newest: { number: number } }, Error, void>,
    "mutate" | "isPending"
  > | null;
  children: ReactNode;
}) {
  return (
    <Collapsible render={<Item variant="outline" role="listitem" />}>
      <ItemContent className="min-w-0 basis-full sm:basis-0">
        <ItemTitle>
          Version {number}
          {isCurrent ? <Badge variant="secondary">Current</Badge> : null}
        </ItemTitle>
        {about}
      </ItemContent>
      <ItemActions>
        <CollapsibleTrigger
          render={
            <Button variant="ghost" size="sm" aria-label={show.label} className="group/show" />
          }
        >
          <ChevronRight
            aria-hidden
            data-icon="inline-start"
            className="transition-transform group-data-panel-open/show:rotate-90"
          />
          {show.text}
        </CollapsibleTrigger>
        {restore ? (
          <PendingButton
            icon={History}
            variant="outline"
            size="sm"
            aria-label={`Restore version ${number}`}
            pending={restore.isPending}
            onClick={() => {
              restore.mutate(undefined, {
                onSuccess: ({ newest }) =>
                  toast.success(`Version ${number} is back as version ${newest.number}.`),
                onError: (error) =>
                  toast.error(
                    codeOf(error) === "changed_elsewhere"
                      ? "Someone else just saved a newer version. Look at it before you restore."
                      : explain(error),
                  ),
              });
            }}
          >
            Restore
          </PendingButton>
        ) : null}
      </ItemActions>
      <CollapsibleContent className="basis-full">{children}</CollapsibleContent>
    </Collapsible>
  );
}
