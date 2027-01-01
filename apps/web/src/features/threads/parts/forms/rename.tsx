import { threadTitle } from "@company/shared";
import { Check } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { TextField } from "@/components/common/text-field";
import { explainOrganize } from "@/features/threads/model/wording";
import { FormButtons } from "@/features/threads/parts/forms/form";
import type { FormProps } from "@/features/threads/parts/forms/form";
import { codeOf } from "@/lib/api/refusal";

export function RenameForm({
  thread: { title: current, question },
  isPending,
  error,
  save,
}: FormProps) {
  const [text, setText] = useState(current ?? "");
  const checked = threadTitle.safeParse(text);
  return (
    <form
      noValidate
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (checked.success) {
          save({ action: "rename", title: checked.data, base: current });
        }
      }}
    >
      <TextField
        label="Name"
        hint="Everyone in the thread sees it. Empty shows the first message again."
        error={checked.error?.issues[0]?.message}
        value={text}
        placeholder={question}
        readOnly={isPending}
        onText={setText}
      />
      {error ? (
        <ErrorText>
          {codeOf(error) !== "changed_elsewhere"
            ? explainOrganize(error)
            : current === null
              ? "Someone took its name away since. Save again to use yours."
              : `Someone called it “${current}” since. Save again to use your name instead.`}
        </ErrorText>
      ) : null}
      <FormButtons icon={Check} label="Save" isPending={isPending} isReady={checked.success} />
    </form>
  );
}
