import { customerKind } from "@company/shared";
import type { DealSummary, Me, SalesKind, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, CircleUserRound, Handshake, Trash2, Users } from "lucide-react";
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
import { companiesQuery, contactsQuery, dealsQuery } from "@/lib/queries";

const icons: Record<SalesKind, Record<View, LucideIcon>> = {
  deal: { all: Handshake, mine: CircleUserRound },
  company: { all: Building2, mine: CircleUserRound },
  contact: { all: Users, mine: CircleUserRound },
};

export function SalesPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data: company } = useQuery(companiesQuery(workspace.id));
  const { data: contact } = useQuery(contactsQuery(workspace.id));
  const { data: { deals: deal } = {} } = useQuery(dealsQuery(workspace.id));
  const shown = useCustomerView();
  const { pathname } = useLocation();
  const rows = { company, contact, deal };
  const count = (kind: SalesKind, view: View) => {
    const all: Array<Pick<DealSummary, "owner">> | undefined = rows[kind];
    return all && customersIn(view, all, me.user.id).length;
  };
  return (
    <>
      <SidebarContent>
        {(["deal", ...customerKind.options] as const).map((kind) => (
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
