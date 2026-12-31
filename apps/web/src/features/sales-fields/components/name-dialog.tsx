import { changeSalesSettingsInput } from "@company/shared";
import type { ChangeSalesSettingsInput } from "@company/shared";
import { Check, Plus } from "lucide-react";
import { TextDialog } from "@/components/common/text-dialog";
import {
  describeRefusal,
  useSettingsChange,
} from "@/features/sales-fields/hooks/use-sales-settings";

/** Asks for the name of something in the settings of sales, which is new or gets another one. */
export function NameDialog({
  title,
  description,
  start = "",
  action,
  inputOf,
  onClose,
}: {
  title: string;
  description: string;
  start?: string;
  /** For something new. */
  action?: string;
  inputOf: (name: string) => ChangeSalesSettingsInput;
  onClose: () => void;
}) {
  const { mutateAsync, isPending, error, reset } = useSettingsChange();
  return (
    <TextDialog
      title={title}
      description={description}
      label="Name"
      start={start}
      {...(action ? { icon: Plus, action } : { icon: Check })}
      read={(text) => changeSalesSettingsInput.safeParse(inputOf(text))}
      edit={{ isPending, refusal: error && describeRefusal(error), forget: reset }}
      save={(input) =>
        mutateAsync(input).then(
          () => ({ isSaved: true }),
          () => ({ isSaved: false, now: null }),
        )
      }
      onClose={onClose}
    />
  );
}
