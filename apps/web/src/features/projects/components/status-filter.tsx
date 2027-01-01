import { projectStatusName } from "@company/shared";
import type { ProjectStatus } from "@company/shared";
import { ListFilter, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { projectStatusOptions } from "@/features/projects/parts/project-status";

/** Shows only the projects with one of these. */
export function StatusFilter({
  status,
  onFilter,
}: {
  status: Array<ProjectStatus>;
  onFilter: (status: Array<ProjectStatus>) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
        <ListFilter aria-hidden data-icon="inline-start" />
        <span className="max-sm:sr-only">Filter</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {projectStatusOptions("project").map(({ value, label, icon }) => (
          <DropdownMenuCheckboxItem
            key={value}
            checked={status.includes(value)}
            onCheckedChange={(isOn) => {
              onFilter(isOn ? [...status, value] : status.filter((each) => each !== value));
            }}
          >
            {icon}
            {label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ChosenStatus({
  status,
  onClear,
}: {
  status: Array<ProjectStatus>;
  onClear: () => void;
}) {
  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap gap-2 px-4 pb-3">
      <Badge variant="secondary" className="max-w-full">
        <span className="truncate">
          Status: {status.map((each) => projectStatusName.project[each]).join(", ")}
        </span>
      </Badge>
      <Button variant="ghost" size="xs" onClick={onClear}>
        <X aria-hidden data-icon="inline-start" />
        Clear filters
      </Button>
    </div>
  );
}
