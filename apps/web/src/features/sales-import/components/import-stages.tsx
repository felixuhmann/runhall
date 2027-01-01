import type { DealStage, ImportPreview } from "@company/shared";
import { useId } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { inFull } from "@/features/sales-import/model/sales-import";
import { GoalSelect } from "./goal-select.tsx";

export function ImportStages({
  preview,
  stages,
  onChange,
}: {
  preview: ImportPreview;
  stages: Array<DealStage>;
  onChange: (name: string, to: string | null) => void;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-2">
      <h3 id={id} className="text-sm font-medium">
        Stages that you do not have
      </h3>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead>In your file</TableHead>
            <TableHead className="hidden w-20 text-right sm:table-cell">Deals</TableHead>
            <TableHead className="w-1/2 sm:w-2/5">Goes to</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {preview.stages.map(({ name, count, to }) => (
            <TableRow key={name}>
              <TableCell className="wrap-anywhere whitespace-normal">{name}</TableCell>
              <TableCell className="hidden text-right sm:table-cell">
                <span className="text-muted-foreground tabular-nums">{inFull(count)}</span>
              </TableCell>
              <TableCell>
                <GoalSelect
                  label={`${name} goes to`}
                  value={to}
                  none="Leave these deals out"
                  groups={[
                    {
                      name: "Stages",
                      goals: stages.map((stage) => ({ value: stage.id, label: stage.name })),
                    },
                  ]}
                  onChange={(next) => {
                    onChange(name, next);
                  }}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
