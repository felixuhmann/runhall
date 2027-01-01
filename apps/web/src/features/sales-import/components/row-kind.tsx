import type { SalesKind } from "@company/shared";
import { useNavigate } from "react-router";
import { Segmented } from "@/components/common/segmented";
import { customerViewName, newImportPath } from "@/features/customers/model/address";
import { customerIcon } from "@/features/customers/parts/icons";
import { useShell } from "@/hooks/use-shell";

const knownBy: Record<SalesKind, string> = {
  company: "Companies are known by their domain, or else by their name.",
  contact: "Contacts are known by their email address. Their companies come along.",
  deal: "Every deal needs a company and a stage. Its company comes along when it is new. Won and lost deals are left out.",
};

/** Asks what each row of the file is. Every kind has an address of its own. */
export function RowKind({ kind }: { kind: SalesKind }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  return (
    <div className="grid gap-2">
      <h2 className="text-sm font-medium">What each row is</h2>
      <Segmented
        label="What each row is"
        size="default"
        options={(["company", "contact", "deal"] as const).map((value) => {
          const Icon = customerIcon[value];
          return {
            value,
            name: (
              <>
                <Icon aria-hidden data-icon="inline-start" />
                {customerViewName[value].all}
              </>
            ),
          };
        })}
        value={kind}
        onChange={(next) => void navigate(newImportPath(workspace.id, next), { replace: true })}
      />
      <p className="text-sm text-muted-foreground">{knownBy[kind]}</p>
    </div>
  );
}
