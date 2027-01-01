import type { SalesKind } from "@company/shared";
import { useEffect, useState } from "react";
import { CommandDialog } from "@/components/ui/command";
import { NewCompanyDialog } from "@/features/customers/components/new-company-dialog";
import { NewContactDialog } from "@/features/customers/parts/new-contact-dialog";
import { NewDealDialog } from "@/features/deals/components/new-deal-dialog";
import { dealPath } from "@/features/deals/model/address";
import { useNewPage } from "@/features/pages/parts/use-new-page";
import { useShell } from "@/hooks/use-shell";
import { SearchPanel } from "./search-panel.tsx";

/** Opens with a click or with Command or Control and K. */
export function SearchMenu({
  workspaceId,
  isOpen,
  onOpenChange,
}: {
  workspaceId: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  // Here, because the panel is gone before the page is there.
  const { create } = useNewPage(workspaceId);
  const { me } = useShell();
  const [making, setMaking] = useState<SalesKind | null>(null);
  const stop = () => {
    setMaking(null);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "k" && !event.shiftKey && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        onOpenChange(!isOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen, onOpenChange]);
  return (
    <>
      <CommandDialog
        open={isOpen}
        onOpenChange={onOpenChange}
        title="Search"
        description="Find a page, an issue, a project, an objective, a company, a contact, a deal, a routine or a thread by its words or by what it says, or go to a screen."
      >
        <SearchPanel
          workspaceId={workspaceId}
          onNew={(kind) => {
            if (kind === "page") {
              create(null);
            } else {
              setMaking(kind);
            }
          }}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      </CommandDialog>
      {making === "company" ? <NewCompanyDialog onClose={stop} /> : null}
      {making === "contact" ? <NewContactDialog onClose={stop} /> : null}
      {making === "deal" ? (
        <NewDealDialog
          start={{ stageId: null, companyId: null, ownerId: me.user.id }}
          pathOf={({ id }) => dealPath(workspaceId, id)}
          onClose={stop}
        />
      ) : null}
    </>
  );
}
