import { useQuery } from "@tanstack/react-query";
import { Box } from "lucide-react";
import { useState } from "react";
import { SearchBox, SearchDialog, SearchOption } from "@/components/common/search-list";
import { projectsQuery } from "@/features/projects/api/queries";
import { useShell } from "@/hooks/use-shell";

/** Finds a project for an objective. */
export function AddProject({
  without,
  onPick,
  onClose,
}: {
  without: ReadonlySet<string>;
  onPick: (projectId: string) => void;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const query = useQuery(projectsQuery(workspace.id));
  const [text, setText] = useState("");
  const others = query.data?.filter(({ id }) => !without.has(id)) ?? [];
  const wanted = text.trim().toLowerCase();
  const found = others.filter(({ name }) => name.toLowerCase().includes(wanted));
  return (
    <SearchDialog
      title="Add project"
      description="Choose a project."
      query={query}
      failed="The projects did not load."
      onClose={onClose}
    >
      {() => (
        <SearchBox
          label="Add project"
          placeholder="Find a project…"
          text={text}
          onText={setText}
          empty={others.length > 0 ? "No project matches." : "No more projects to add."}
        >
          {found.map(({ id, name }) => (
            <SearchOption
              key={id}
              value={id}
              icon={<Box aria-hidden />}
              onChoose={() => {
                onClose();
                onPick(id);
              }}
            >
              {name}
            </SearchOption>
          ))}
        </SearchBox>
      )}
    </SearchDialog>
  );
}
