import { inputInWords } from "@company/shared";
import type { AskedField, ChangeStart, WatchableTool } from "@company/shared";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { OptionSelect } from "@/components/common/option-select";
import { TextField } from "@/components/common/text-field";
import { FieldDescription } from "@/components/ui/field";
import { aboutOf, askedWith, LOOK_STEPS, unaskedOf } from "@/features/routines/model/starts";
import { explain } from "@/lib/api/explain";
import type { StartProps } from "./start-props.ts";
import { StepSelect } from "./step-select.tsx";

type Asked = ChangeStart["input"];

export interface ToolsToWatch {
  /** Undefined until they are known. */
  list: Array<WatchableTool> | undefined;
  error: Error | null;
  /** Whether someone chose the agent whose tools they are. */
  hasAgent: boolean;
}

/** What Runhall looks at every so many minutes, and with which tool of the agent. */
export function ChangeStartFields({
  tools: { list, error, hasAgent },
  start,
  kind,
  onChange,
}: StartProps<"change"> & { tools: ToolsToWatch }) {
  const tools = list ?? [];
  const fields = tools.find(({ tool }) => tool === start.tool)?.fields ?? [];
  const others = inputInWords({ input: unaskedOf(start.input, fields) });
  return (
    <>
      {kind}
      <OptionSelect
        aria-label="Tool to look with"
        className="w-full"
        placeholder="Choose a tool"
        value={start.tool || null}
        options={[
          ...tools.map(({ tool, name }) => ({ value: tool, label: name })),
          ...(start.tool && !tools.some(({ tool }) => tool === start.tool)
            ? [{ value: start.tool, label: start.name }]
            : []),
        ]}
        onChange={(tool) => {
          const name = tools.find((it) => it.tool === tool)?.name ?? start.name;
          onChange({ ...start, tool, name, input: tool === start.tool ? start.input : {} });
        }}
      />
      {error ? <ErrorText>{explain(error)}</ErrorText> : null}
      {hasAgent ? null : (
        <FieldDescription>Choose an agent first. It looks with one of its tools.</FieldDescription>
      )}
      {hasAgent && list?.length === 0 ? (
        <FieldDescription>
          This agent has no connected tool that only reads and whose rule is On. Add one in its
          settings.
        </FieldDescription>
      ) : null}
      {fields.map((field) => (
        <AskedInput
          key={`${start.tool} ${field.name}`}
          field={field}
          input={start.input}
          onChange={(input) => {
            onChange({ ...start, input });
          }}
        />
      ))}
      {/* All of it while the fields are not known, so that nobody saves a filter unseen. */}
      {others ? <FieldDescription>{`Also asked: ${others}`}</FieldDescription> : null}
      <div className="flex">
        <StepSelect
          value={start.every}
          steps={LOOK_STEPS}
          onChange={(every) => {
            onChange({ ...start, every });
          }}
        />
      </div>
      <FieldDescription>
        What it shows when you first save this counts as seen. Only what is new after that starts a
        run.
      </FieldDescription>
    </>
  );
}

const NOT_SET = "not set";
const YES = "yes";
const NO = "no";

/** One thing that the tool is asked. An empty one is not asked. */
function AskedInput({
  field,
  input,
  onChange,
}: {
  field: AskedField;
  input: Asked;
  onChange: (input: Asked) => void;
}) {
  const { name, title, kind, choices, isRequired } = field;
  const value = input[name];
  const set = (next: Asked[string] | undefined) => {
    onChange(askedWith(input, name, next));
  };
  const text = typeof value === "string" || typeof value === "number" ? String(value) : "";
  if (kind === "text" || kind === "number") {
    return (
      <TextField
        label={title}
        hint={aboutOf(field)}
        type={kind}
        placeholder={isRequired ? undefined : "Optional"}
        value={text}
        onText={(next) => {
          const typed = kind === "number" ? Number(next) : next;
          set(next === "" ? undefined : typed);
        }}
      />
    );
  }
  const isFlag = kind === "flag";
  const answer = value === true ? YES : NO;
  return (
    <FormField label={title} hint={aboutOf(field)}>
      {(control) => (
        <OptionSelect
          {...control}
          className="w-full"
          value={isFlag && typeof value === "boolean" ? answer : text || NOT_SET}
          options={[
            { value: NOT_SET, label: "Not set" },
            ...(isFlag
              ? [
                  { value: YES, label: "Yes" },
                  { value: NO, label: "No" },
                ]
              : choices.map((choice) => ({ value: choice, label: choice }))),
          ]}
          onChange={(next) => {
            const picked = isFlag ? next === YES : next;
            set(next === NOT_SET ? undefined : picked);
          }}
        />
      )}
    </FormField>
  );
}
