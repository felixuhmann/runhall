import { Lock, MessageSquare, Users } from "lucide-react";
import { FormField } from "@/components/common/form-field";
import { OptionSelect } from "@/components/common/option-select";
import { FixedField } from "@/features/routines/parts/form/fixed-field";

const FOREVER = "Each run opens a new thread for the same people. Neither can change later.";

/** Who sees the runs of a new routine. Only a public agent leaves a choice. */
export function AudienceField({
  agent,
  isShared,
  answersTo,
  onShare,
}: {
  /** The name of a public agent. */
  agent: string | null;
  isShared: boolean;
  /** The agent in whose thread it answers, when it does. */
  answersTo: string | null;
  onShare: (isShared: boolean) => void;
}) {
  const everyone = `Everyone with access to ${agent ?? ""}`;
  if (answersTo !== null) {
    return (
      <>
        <FixedField
          label="Who can use it"
          icon={isShared ? Users : Lock}
          hint="It answers in a thread, so it is for whoever reads that. This can never change."
        >
          {isShared ? everyone : "Only me"}
        </FixedField>
        <FixedField label="Answers in" icon={MessageSquare}>
          The thread where {answersTo} suggested it
        </FixedField>
      </>
    );
  }
  if (agent === null) {
    return (
      <FixedField label="Who can use it" icon={Lock} hint={FOREVER}>
        Only me
      </FixedField>
    );
  }
  return (
    <FormField label="Who can use it" hint={FOREVER}>
      {(control) => (
        <OptionSelect
          {...control}
          className="w-full"
          icon={isShared ? <Users aria-hidden /> : <Lock aria-hidden />}
          value={isShared ? "everyone" : "me"}
          options={[
            { value: "me", label: "Only me" },
            { value: "everyone", label: everyone },
          ]}
          onChange={(who) => {
            onShare(who === "everyone");
          }}
        />
      )}
    </FormField>
  );
}
