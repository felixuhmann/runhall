import type { SkillVersion } from "@company/shared";
import { useState } from "react";
import type { ReactNode } from "react";
import { FormField } from "@/components/common/form-field";
import { TextField } from "@/components/common/text-field";
import { Textarea } from "@/components/ui/textarea";
import { FilesField } from "@/features/skills/components/files-field";
import { skillProblemsOf } from "@/features/skills/model/skill";
import type { SkillValues } from "@/features/skills/model/skill";

/** Everything that someone writes about a skill. `children` holds the buttons. */
export function SkillForm({
  values,
  from,
  isLocked,
  onChange,
  onSubmit,
  after,
  children,
}: {
  values: SkillValues;
  /** The version they started from. */
  from?: (SkillVersion & { skillId: string }) | undefined;
  /** Nothing can be written meanwhile. */
  isLocked: boolean;
  onChange: (change: (now: SkillValues) => Partial<SkillValues>) => void;
  onSubmit: () => void;
  /** More fields, which lock with these. */
  after?: ReactNode;
  children: ReactNode;
}) {
  const [isTried, setIsTried] = useState(false);
  const problems = isTried ? skillProblemsOf(values) : [];
  const problemOf = (field: string) => problems.find((problem) => problem.field === field)?.message;
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        setIsTried(true);
        const [first] = skillProblemsOf(values);
        if (first) {
          event.currentTarget.querySelector<HTMLElement>(`[name=${first.field}]`)?.focus();
        } else {
          onSubmit();
        }
      }}
    >
      <fieldset disabled={isLocked} className="contents">
        <TextField
          label="Name"
          hint="Small letters, digits and hyphens. People start the skill with / and this name."
          error={problemOf("name")}
          name="name"
          value={values.name}
          autoCapitalize="none"
          placeholder="weekly-report"
          onText={(typed) => {
            onChange(() => ({ name: typed }));
          }}
        />
        <FormField
          label="Description"
          hint="What it does and when to use it. Agents choose a skill by this text."
          error={problemOf("description")}
        >
          {(control) => (
            <Textarea
              {...control}
              name="description"
              value={values.description}
              placeholder="Writes the weekly report for the team. Use it when someone asks for a report about a week."
              onChange={({ target }) => {
                onChange(() => ({ description: target.value }));
              }}
            />
          )}
        </FormField>
        <FormField
          label="Instructions"
          hint="How the work is done, step by step. Name the files below where they are needed."
          error={problemOf("body")}
        >
          {(control) => (
            <Textarea
              {...control}
              name="body"
              className="max-h-128 min-h-64"
              value={values.body}
              onChange={({ target }) => {
                onChange(() => ({ body: target.value }));
              }}
            />
          )}
        </FormField>
        <FilesField
          files={values.files}
          from={from}
          onChange={(change) => {
            onChange(({ files }) => ({ files: change(files) }));
          }}
        />
        {after}
      </fieldset>
      {children}
    </form>
  );
}
