import { useQuery } from "@tanstack/react-query";
import { Package, Plus } from "lucide-react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { pluginsQuery } from "@/features/connections/api/queries";
import { PluginCard } from "@/features/connections/components/plugin-card";
import { pluginsPath } from "@/features/skills/model/address";
import { useShell } from "@/hooks/use-shell";

export function Plugins() {
  const { workspace } = useShell();
  const add = (
    <LinkButton icon={Plus} size="sm" to={pluginsPath(workspace.id) + "/new"}>
      Add plugin
    </LinkButton>
  );
  return (
    <Screen title="Plugins" actions={add}>
      <p className="text-sm text-muted-foreground">
        A plugin brings skills and MCP servers that belong together, and removing it takes them all
        away.
      </p>
      <Loaded query={useQuery(pluginsQuery(workspace.id))}>
        {(plugins) =>
          plugins.length > 0 ? (
            plugins.map((plugin) => <PluginCard key={plugin.id} plugin={plugin} />)
          ) : (
            <EmptyState
              icon={Package}
              title="No plugins yet"
              body="Add one from GitHub or upload it. You see each part before it is installed."
            />
          )
        }
      </Loaded>
    </Screen>
  );
}
