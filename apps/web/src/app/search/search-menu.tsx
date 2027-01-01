import type { SalesKind } from "@company/shared";
import { Fragment, useEffect, useState } from "react";
import { DraftPlace, useDialogPlace } from "@/components/common/draft-place";
import { CommandDialog } from "@/components/ui/command";
import { NewCompanyDialog } from "@/features/customers/components/new-company-dialog";
import { NewContactDialog } from "@/features/customers/parts/new-contact-dialog";
import { NewDealDialog } from "@/features/deals/components/new-deal-dialog";
import { dealPath } from "@/features/deals/model/address";
import { useNewPage } from "@/features/pages/parts/use-new-page";
import { useShell } from "@/hooks/use-shell";
import { askToClose } from "@/lib/leaving";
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
  // Each one that someone begins is a new form, also of the same kind.
  const [making, setMaking] = useState<{ kind: SalesKind; key: string } | null>(null);
  // Around the form, so that beginning another one asks about its words.
  const { id: formId, place } = useDialogPlace();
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
              askToClose(formId, () => {
                setMaking({ kind, key: crypto.randomUUID() });
              });
            }
          }}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      </CommandDialog>
      <DraftPlace value={place}>
        <Fragment key={making?.key}>
          {making?.kind === "company" ? <NewCompanyDialog onClose={stop} /> : null}
          {making?.kind === "contact" ? <NewContactDialog onClose={stop} /> : null}
          {making?.kind === "deal" ? (
            <NewDealDialog
              start={{ stageId: null, companyId: null, ownerId: me.user.id }}
              pathOf={({ id }) => dealPath(workspaceId, id)}
              onClose={stop}
            />
          ) : null}
        </Fragment>
      </DraftPlace>
    </>
  );
}
