import type { ReactNode } from "react";
import { Link } from "react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TabLinks = ({
  tabs,
  isReplacing,
}: {
  tabs: Array<{ value: string; label: string; to: string }>;
  /** Otherwise the router decides, which replaces only the address that is open already. */
  isReplacing?: true;
}) => (
  <TabsList>
    {tabs.map(({ value, label, to }) => (
      <TabsTrigger
        key={value}
        value={value}
        nativeButton={false}
        render={<Link to={to} {...(isReplacing && { replace: true })} />}
      >
        {label}
      </TabsTrigger>
    ))}
  </TabsList>
);

/** Each tab has an address of its own below `base`, except for Overview, which stands at it. */
export const ScreenTabs = <Tab extends string>({
  base,
  tab,
  tabs,
}: {
  base: string;
  tab: Tab;
  tabs: Array<{ value: Tab; label: string }>;
}) => (
  <Tabs value={tab} className="mx-4 mb-3">
    <TabLinks
      tabs={tabs.map((it) => ({
        ...it,
        to: it.value === "overview" ? base : `${base}/${it.value}`,
      }))}
    />
  </Tabs>
);

/**
 * Tabs around forms. Each has an address below `base`, so that leaving one with unsaved changes asks
 * like leaving the screen. Back leads to the screen before them, not to another tab.
 */
export const AddressTabs = ({
  base,
  search = "",
  tabs,
  open,
  children,
}: {
  base: string;
  search?: string;
  /** The first one stands at `base` itself, with an empty path. */
  tabs: Array<{ path: string; label: string }>;
  open: string;
  children: ReactNode;
}) => (
  <Tabs value={open}>
    <TabLinks
      isReplacing
      tabs={tabs.map(({ path, label }) => ({
        value: path,
        label,
        to: (path ? `${base}/${path}` : base) + search,
      }))}
    />
    <TabsContent value={open} className="mt-4">
      {children}
    </TabsContent>
  </Tabs>
);
