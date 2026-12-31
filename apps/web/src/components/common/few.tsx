import { ArrowRight, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { LinkButton } from "@/components/common/buttons";
import { ListCard } from "@/components/common/list-card";
import { Button } from "@/components/ui/button";

export const SHOWN = 5;

/** The first few of something, with ways to add one and to see all. */
export function Few({
  title,
  count,
  add,
  onAdd,
  all,
  nothing,
  children,
}: {
  title: string;
  count: number;
  add: string;
  onAdd: () => void;
  /** Where all of them stand. */
  all: string;
  nothing: string;
  children: ReactNode;
}) {
  return (
    <ListCard
      title={title}
      head={
        <>
          <span className="text-muted-foreground tabular-nums">{count}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label={add}
            title={add}
            onClick={onAdd}
          >
            <Plus aria-hidden />
          </Button>
        </>
      }
    >
      {count > 0 ? (
        <ul className="divide-y border-t">{children}</ul>
      ) : (
        <p className="border-t px-4 py-3 text-muted-foreground">{nothing}</p>
      )}
      {count > SHOWN ? (
        <div className="border-t px-1.5 py-1">
          <LinkButton icon={ArrowRight} variant="ghost" size="sm" to={all}>
            Show all {count}
          </LinkButton>
        </div>
      ) : null}
    </ListCard>
  );
}
