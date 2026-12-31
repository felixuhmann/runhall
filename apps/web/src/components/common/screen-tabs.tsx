import { Link } from "react-router";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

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
    <TabsList>
      {tabs.map(({ value, label }) => (
        <TabsTrigger
          key={value}
          value={value}
          nativeButton={false}
          render={<Link to={value === "overview" ? base : `${base}/${value}`} />}
        >
          {label}
        </TabsTrigger>
      ))}
    </TabsList>
  </Tabs>
);
