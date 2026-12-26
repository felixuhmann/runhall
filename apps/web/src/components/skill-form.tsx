import type { SkillVersion } from "@company/shared";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { FormField } from "@/components/form-field";
import { FilesField } from "@/components/skill-files";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { skillProblemsOf } from "@/lib/skills";
import type { SkillValues } from "@/lib/skills";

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
  onChange: (change: Partial<SkillValues>) => void;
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
        <FormField
          label="Name"
          hint="Small letters, digits and hyphens. People start the skill with / and this name."
          error={problemOf("name")}
        >
          {(control) => (
            <Input
              {...control}
              name="name"
              value={values.name}
              autoComplete="off"
              autoCapitalize="none"
              placeholder="weekly-report"
              onChange={({ target }) => {
                onChange({ name: target.value });
              }}
            />
          )}
        </FormField>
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
                onChange({ description: target.value });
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
                onChange({ body: target.value });
              }}
            />
          )}
        </FormField>
        <FilesField
          files={values.files}
          from={from}
          onChange={(files) => {
            onChange({ files });
          }}
        />
        {after}
      </fieldset>
      {children}
    </form>
  );
}

const audiences = [
  {
    value: "team",
    title: "Team",
    text: "Everyone in the workspace sees it, can start it and can manage it. Every agent can find it.",
  },
  {
    value: "mine",
    title: "Mine",
    text: "Only you see it. It works in your own threads with Ask and with private agents, never with a public agent.",
  },
] as const;

/** Whom a new skill is for. */
export function SkillAudience({
  isMine,
  onChange,
}: {
  isMine: boolean;
  onChange: (isMine: boolean) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldTitle id={id}>Who it is for</FieldTitle>
      <RadioGroup
        aria-labelledby={id}
        value={isMine ? "mine" : "team"}
        onValueChange={(next) => {
          onChange(next === "mine");
        }}
      >
        {audiences.map(({ value, title, text }) => (
          <FieldLabel key={value} htmlFor={`${id}-${value}`}>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>{title}</FieldTitle>
                <FieldDescription>{text}</FieldDescription>
              </FieldContent>
              <RadioGroupItem id={`${id}-${value}`} value={value} />
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      <FieldDescription>You can make your own skill a team skill later.</FieldDescription>
    </Field>
  );
}
