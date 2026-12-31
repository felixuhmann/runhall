import type { AgentInput } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode } from "react";
import { FormField } from "@/components/common/form-field";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FacePicker } from "@/features/agents/components/face-picker";
import { problemsOf } from "@/features/agents/model/agent";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { endpointsOf } from "@/features/models/model/sources";
import { ModelPicker } from "@/features/models/parts/model-picker";
import { NoModels } from "@/features/models/parts/no-models";
import { SkillChecklist } from "@/features/skills/parts/skill-checklist";
import { useShell } from "@/hooks/use-shell";

/** Everything that someone writes about an agent. `children` holds the buttons. */
export function AgentForm({
  agentId,
  values,
  isPublic,
  onChange,
  onSubmit,
  isLocked = false,
  isReadOnly = false,
  before,
  after,
  children,
}: {
  /** Null for a new one. */
  agentId: string | null;
  values: AgentInput;
  isPublic: boolean;
  onChange: (change: Partial<AgentInput>) => void;
  onSubmit: () => void;
  /** Nothing can be written meanwhile. The buttons stay as they are. */
  isLocked?: boolean;
  /** The words can be selected and copied, and nothing can be changed. */
  isReadOnly?: boolean;
  /** More fields above and below these, which lock with them. */
  before?: ReactNode;
  after?: ReactNode;
  children: ReactNode;
}) {
  const { workspace } = useShell();
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const sources = choices.data && endpointsOf(choices.data);
  const [isTried, setIsTried] = useState(false);
  const problems = isTried ? problemsOf(values) : [];
  const problemOf = (field: keyof AgentInput) =>
    problems.find((problem) => problem.field === field)?.message;
  return (
    <form
      noValidate
      // Without a column of its own width, one long word would widen the whole form.
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        setIsTried(true);
        const [first] = problemsOf(values);
        if (first) {
          event.currentTarget.querySelector<HTMLElement>(`[name=${first.field}]`)?.focus();
        } else {
          onSubmit();
        }
      }}
    >
      <fieldset disabled={isLocked} className="contents">
        {before}
        <div className="flex items-start gap-3">
          <FormField label="Name" error={problemOf("name")}>
            {(control) => (
              <Input
                {...control}
                name="name"
                value={values.name}
                readOnly={isReadOnly}
                autoComplete="off"
                placeholder="Finance"
                onChange={({ target }) => {
                  onChange({ name: target.value });
                }}
              />
            )}
          </FormField>
          <fieldset disabled={isReadOnly} className="shrink-0">
            <FormField label="Face" error={problemOf("face")}>
              {({ id }) => (
                <FacePicker
                  id={id}
                  value={values.face}
                  onChange={(face) => {
                    onChange({ face });
                  }}
                />
              )}
            </FormField>
          </fieldset>
        </div>
        <FormField
          label="Instructions"
          hint="Say what it should do and how you want it done. The first line describes it in lists."
          error={problemOf("instructions")}
        >
          {(control) => (
            <Textarea
              {...control}
              name="instructions"
              className="max-h-96 min-h-40"
              value={values.instructions}
              readOnly={isReadOnly}
              placeholder="Answer questions about invoices and payroll."
              onChange={({ target }) => {
                onChange({ instructions: target.value });
              }}
            />
          )}
        </FormField>
        <Field>
          <FieldTitle>Default model</FieldTitle>
          {choices.data && sources?.length ? (
            <fieldset disabled={isReadOnly}>
              <ModelPicker
                isField
                sources={sources}
                preferred={choices.data.default}
                value={values.model}
                onOpen={() => void choices.refetch()}
                onChange={(model) => {
                  onChange({ model });
                }}
              />
            </fieldset>
          ) : null}
          <FieldDescription>
            {sources?.length === 0 ? (
              <NoModels />
            ) : choices.data && !values.model ? (
              "It has none, so whoever starts a thread has to pick one."
            ) : (
              "New threads start with it. Whoever starts one can pick another."
            )}
          </FieldDescription>
        </Field>
        <SkillChecklist
          agentId={agentId}
          chosen={values.skillIds}
          isPublic={isPublic}
          canAdd={!isReadOnly}
          onChange={(skillIds) => {
            onChange({ skillIds });
          }}
        />
        {after}
      </fieldset>
      {children}
    </form>
  );
}
