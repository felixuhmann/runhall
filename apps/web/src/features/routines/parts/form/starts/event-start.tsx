import { eventInWords } from "@company/shared";
import { FormField } from "@/components/common/form-field";
import { OptionSelect } from "@/components/common/option-select";
import { useFilterOptions } from "@/features/routines/parts/form/use-filter-options";
import { openFilters, startEvents, startOn } from "@/features/routines/model/starts";
import type { Filled, StartFilter } from "@/features/routines/model/starts";
import type { StartProps } from "./start-props.ts";

const ANY = "any";
const labels: Record<StartFilter, string> = {
  stage: "Stage",
  status: "Status",
  label: "Label",
  owner: "Owner",
  project: "Project",
  assignee: "Assignee",
  about: "Comment on",
};

/** What happens in Runhall, and what it has to be about. */
export function EventStartFields({ start, kind, onChange }: StartProps<"event">) {
  const { event } = start;
  const filled: Filled = start.only;
  const options = useFilterOptions(event.startsWith("deal_"));
  return (
    <>
      {kind}
      <OptionSelect
        aria-label="What happens"
        className="w-full"
        value={event}
        options={startEvents.map((value) => ({ value, label: eventInWords(startOn(value)) }))}
        onChange={(next) => {
          onChange(startOn(next, filled));
        }}
      />
      <div className="grid grid-cols-2 gap-3">
        {openFilters(event, filled).map((filter) => {
          const value = filled[filter];
          const known = options[filter];
          const { id, name } =
            typeof value === "object" ? value : { id: value ?? ANY, name: value ?? null };
          return (
            <FormField key={filter} label={labels[filter]}>
              {(control) => (
                <OptionSelect
                  {...control}
                  className="w-full"
                  value={id}
                  options={[
                    { value: ANY, label: "Any" },
                    ...known.map((option) => ({ value: option.id, label: option.name })),
                    ...(id === ANY || known.some((option) => option.id === id)
                      ? []
                      : [{ value: id, label: name ?? "(deleted)" }]),
                  ]}
                  onChange={(next) => {
                    const chosen = known.find((option) => option.id === next);
                    // One that is gone stays as it is, because Any would start far more.
                    if (chosen || next === ANY) {
                      onChange(
                        startOn(event, {
                          ...filled,
                          [filter]: chosen && valueOf(filter, chosen),
                        }),
                      );
                    }
                  }}
                />
              )}
            </FormField>
          );
        })}
      </div>
    </>
  );
}

/** Those that are no words are named by their ID. */
const valueOf = (filter: StartFilter, { id, name }: { id: string; name: string }) =>
  filter === "status" || filter === "about" ? id : { id, name };
