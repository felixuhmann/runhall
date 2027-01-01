import type { DealSummary } from "@company/shared";
import { DayPicker } from "@/components/common/picker";
import { Segmented } from "@/components/common/segmented";
import { TextField } from "@/components/common/text-field";
import type { WinDeal } from "@/features/deals/hooks/use-win-deal";
import { LeadPicker } from "@/features/projects/parts/pickers";
import { Box, CheckField } from "./closing-fields.tsx";
import { DealProjectPicker } from "./deal-project-picker.tsx";

const projectKinds = [
  { value: "new", name: "New" },
  { value: "known", name: "Existing" },
  { value: "none", name: "None" },
] as const;

/** Asks for the project in which the work of a won deal goes on. */
export function WonProject({
  deal,
  win: { form, leadId, write, choose, chooseKind, wrong },
}: {
  deal: DealSummary;
  win: WinDeal;
}) {
  return (
    <Box
      title="Project"
      aside={
        <Segmented label="Project" options={projectKinds} value={form.kind} onChange={chooseKind} />
      }
    >
      {form.kind === "new" ? (
        <>
          <TextField
            label="Name"
            error={wrong.name}
            value={form.name}
            onText={(name) => {
              write({ name });
            }}
          />
          <div className="flex min-w-0 flex-wrap gap-2">
            <LeadPicker
              kind="project"
              value={leadId}
              onChange={(chosen) => {
                choose({ leadId: chosen });
              }}
            />
            <DayPicker
              label="Target"
              value={form.targetOn}
              onChange={(targetOn) => {
                choose({ targetOn });
              }}
            />
          </div>
          <CheckField
            isChecked={form.withDescription}
            onChange={(withDescription) => {
              choose({ withDescription });
            }}
          >
            Start its home page with the description of the deal
          </CheckField>
        </>
      ) : null}
      {form.kind === "known" ? (
        <div className="flex min-w-0">
          <DealProjectPicker
            companyId={deal.company.id}
            value={form.knownId}
            known={deal.project}
            onChange={(knownId) => {
              choose({ knownId });
            }}
          />
        </div>
      ) : null}
      {form.kind === "none" ? null : (
        <CheckField
          isChecked={form.withLinks}
          onChange={(withLinks) => {
            choose({ withLinks });
          }}
        >
          Take over pages and links
        </CheckField>
      )}
    </Box>
  );
}
