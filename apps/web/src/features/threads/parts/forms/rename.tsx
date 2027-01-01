import { threadTitle } from "@company/shared";
import { Check } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { TextField } from "@/components/common/text-field";
import { explainRename } from "@/features/threads/model/wording";
import { FormButtons } from "@/features/threads/parts/forms/form";
import type { FormProps } from "@/features/threads/parts/forms/form";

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
      {error ? <ErrorText>{explainRename(error, current)}</ErrorText> : null}
      <FormButtons icon={Check} label="Save" isPending={isPending} isReady={checked.success} />
    </form>
  );
}
