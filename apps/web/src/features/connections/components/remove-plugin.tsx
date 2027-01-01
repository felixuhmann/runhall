import type { Plugin } from "@company/shared";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { IconButton } from "@/components/common/icon-button";
import { useRemovePlugin } from "@/features/connections/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { formatNames } from "@/lib/format/names";

const counted = (count: number, what: string) =>
  count > 0 ? [`${count} ${what}${count === 1 ? "" : "s"}`] : [];

const names = (items: Array<{ name: string }>) => formatNames(items.map(({ name }) => name));

function loserOf({ isMine, owner }: Plugin) {
  if (isMine) {
    return "You lose";
  }
  return owner ? `${owner.name} loses` : "Everyone loses";
}

/** Asks first, and says what goes with it. */
export function RemovePlugin({ plugin }: { plugin: Plugin }) {
  const { workspace } = useShell();
  const [isAsking, setIsAsking] = useState(false);
  const { id, name, isMine, owner, servers, agents } = plugin;
  const skills = plugin.skills.filter(({ isArchived }) => !isArchived);
  const parts = [...skills, ...servers].map((part) => part.id);
  const remove = useRemovePlugin(workspace.id, id, parts);
  const forAll = skills.filter((skill) => skill.forAll);
  const lines = [
    { title: "Skills", items: skills, text: "Archived. You can bring them back one by one." },
    { title: "MCP servers", items: servers, text: "Removed with all their saved accounts." },
    { title: "Agents that use them", items: owner ? [] : agents, text: "" },
  ].filter(({ items }) => items.length > 0);
  return (
    <>
      <IconButton
        size="icon"
        label={"Remove " + name}
        onClick={() => {
          setIsAsking(true);
        }}
      >
        <Trash2 aria-hidden />
      </IconButton>
      <Confirm
        // Other parts make it another question, which begins with Cancel again.
        key={parts.join()}
        icon={Trash2}
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        title={`Remove ${name}?`}
        body={
          skills.length + servers.length > 0
            ? `${loserOf(plugin)} ${formatNames([
                ...counted(skills.length, "skill"),
                ...counted(servers.length, "MCP server"),
              ])}.${isMine || owner ? "" : " Agents that you cannot see may use them too."}`
            : "All its skills are archived already, and stay so."
        }
        details={
          lines.length > 0 ? (
            <dl className="grid gap-3 text-sm wrap-anywhere">
              {lines.map(({ title, items, text }) => (
                <div key={title}>
                  <dt className="font-medium">{title}</dt>
                  <dd>{names(items)}</dd>
                  {text ? <dd className="text-muted-foreground">{text}</dd> : null}
                </div>
              ))}
              {forAll.length > 0 ? (
                <div>
                  <dt className="font-medium">Every agent</dt>
                  <dd>Loses {names(forAll)}.</dd>
                </div>
              ) : null}
            </dl>
          ) : null
        }
        action="Remove plugin"
        mutation={remove}
        onDone={() => toast.success(`${name} is removed.`)}
      />
    </>
  );
}
