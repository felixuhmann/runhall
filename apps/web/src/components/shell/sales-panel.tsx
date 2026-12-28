import { customerKind } from "@company/shared";
import type { CustomerKind, Me, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, CircleUserRound, Trash2, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useLocation } from "react-router";
import { PanelItem } from "@/components/shell/panel-item";
import { SidebarContent, SidebarFooter, SidebarGroup, SidebarMenu } from "@/components/ui/sidebar";
import {
  customerViewName,
  customersIn,
  customersPath,
  salesTrashPath,
  useCustomerView,
} from "@/lib/customers";
import type { View } from "@/lib/customers";
import { companiesQuery, contactsQuery } from "@/lib/queries";

const icons: Record<CustomerKind, Record<View, LucideIcon>> = {
  company: { all: Building2, mine: CircleUserRound },
  contact: { all: Users, mine: CircleUserRound },
};

export function SalesPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data: companies } = useQuery(companiesQuery(workspace.id));
  const { data: contacts } = useQuery(contactsQuery(workspace.id));
  const shown = useCustomerView();
  const { pathname } = useLocation();
  const count = (kind: CustomerKind, view: View) =>
    kind === "company"
      ? companies && customersIn(view, companies, me.user.id).length
      : contacts && customersIn(view, contacts, me.user.id).length;
  return (
    <>
      <SidebarContent>
        {customerKind.options.map((kind) => (
          <SidebarGroup key={kind} className="py-1">
            <SidebarMenu>
              {(["all", "mine"] as const).map((view) => (
                <PanelItem
                  key={view}
                  label={customerViewName[kind][view]}
                  to={customersPath(workspace.id, kind, view)}
                  icon={icons[kind][view]}
                  isActive={
                    pathname.startsWith(customersPath(workspace.id, kind)) && shown === view
                  }
                  count={count(kind, view)}
                />
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <PanelItem
            label="Trash"
            to={salesTrashPath(workspace.id)}
            icon={Trash2}
            isActive={pathname === salesTrashPath(workspace.id)}
          />
        </SidebarMenu>
      </SidebarFooter>
    </>
  );
}
