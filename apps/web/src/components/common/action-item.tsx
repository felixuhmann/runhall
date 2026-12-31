import type { ReactNode } from "react";
import { Item, ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";

/** Something to do on a screen of settings, with what it does. On a phone its button stands below. */
export const ActionItem = ({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) => (
  <Item variant="outline">
    <ItemContent className="basis-full sm:basis-0">
      <ItemTitle>{title}</ItemTitle>
      <p className="text-sm text-muted-foreground">{text}</p>
    </ItemContent>
    <ItemActions>{children}</ItemActions>
  </Item>
);
