import type { KeptView, SavedView } from "@company/shared";
import { Bookmark, Plus } from "lucide-react";
import { useState } from "react";
import { Hint } from "@/components/common/hint";
import { NavItem } from "@/components/common/panel-nav";
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupLabel,
  SidebarMenu,
} from "@/components/ui/sidebar";
import { SaveViewDialog } from "./view-dialogs.tsx";

/** The saved views of an area, and a way to save the list that is open. */
export function ViewsGroup({
  title,
  views,
  open,
  pathOf,
  countOf,
  keep,
}: {
  title: string;
  views: Array<SavedView>;
  /** The ID of the one that is open. */
  open: string | null;
  pathOf: (id: string) => string;
  countOf: (id: string) => number | undefined;
  /** Null where no list is open that can be saved. */
  keep: (() => KeptView) | null;
}) {
  const [saving, setSaving] = useState<KeptView | null>(null);
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{title}</SidebarGroupLabel>
      {keep ? (
        <Hint label="Save view">
          <SidebarGroupAction
            aria-label="Save view"
            onClick={() => {
              setSaving(keep());
            }}
          >
            <Plus aria-hidden />
          </SidebarGroupAction>
        </Hint>
      ) : null}
      <SidebarMenu aria-label="Views">
        {views.map(({ id, name }) => (
          <NavItem
            key={id}
            label={name}
            to={pathOf(id)}
            isActive={open === id}
            icon={<Bookmark aria-hidden />}
            count={countOf(id)}
          />
        ))}
      </SidebarMenu>
      {saving ? (
        <SaveViewDialog
          kept={saving}
          onClose={() => {
            setSaving(null);
          }}
        />
      ) : null}
    </SidebarGroup>
  );
}
