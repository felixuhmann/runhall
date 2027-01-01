import { AlarmClock } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { Input } from "@/components/ui/input";
import { toLocalInput, tomorrowMorning } from "@/features/threads/model/snooze";
import { explainOrganize } from "@/features/threads/model/wording";
import { FormButtons } from "@/features/threads/parts/forms/form";
import type { FormProps } from "@/features/threads/parts/forms/form";
import { codeOf } from "@/lib/api/refusal";

export function SnoozeForm({ thread: { revision }, isPending, error, save }: FormProps) {
  const [value, setValue] = useState(() => toLocalInput(tomorrowMorning(new Date())));
  const [problem, setProblem] = useState<string>();
  return (
    <form
      noValidate
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        // Without a zone, this is a time in the zone of the browser.
        const until = new Date(value);
        const refused = Number.isNaN(until.getTime())
          ? "Choose a day and a time."
          : until <= new Date()
            ? "This time has passed. Choose a later one."
            : undefined;
        setProblem(refused);
        if (!refused) {
          save({ action: "snooze", until: until.toISOString(), base: revision });
        }
      }}
    >
      <FormField
        label="Day and time"
        hint="It comes back then for everyone in the thread, or as soon as someone writes."
        error={problem}
      >
        {(control) => (
          <Input
            {...control}
            type="datetime-local"
            value={value}
            readOnly={isPending}
            onChange={({ target }) => {
              setValue(target.value);
              setProblem(undefined);
            }}
          />
        )}
      </FormField>
      {error ? (
        <ErrorText>
          {codeOf(error) === "changed_elsewhere"
            ? "Something happened in this thread since. Snooze it again to do so anyway."
            : explainOrganize(error)}
        </ErrorText>
      ) : null}
      <FormButtons icon={AlarmClock} label="Snooze" isPending={isPending} isReady />
    </form>
  );
}
