import { zodResolver } from "@hookform/resolvers/zod";
import { createWorkspaceInput, endpoints } from "@company/shared";
import type { Me, WorkspaceKind } from "@company/shared";
import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link, Navigate, useNavigate } from "react-router";
import type { z } from "zod";
import { AccountCard } from "@/components/account-frame";
import { LinkButton, PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { WorkspaceMark } from "@/components/names";
import { TimeZonePicker, localTimeZone } from "@/components/time-zone";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { call, codeOf } from "@/lib/api";
import { describeAccess, explain } from "@/lib/messages";
import { useChange } from "@/lib/queries";

const kindName: Record<WorkspaceKind, string> = { team: "Team", private: "Private" };

export function Start({ me }: { me: Me }) {
  const [first, second] = me.workspaces;
  if (second) {
    return <Navigate to="/workspaces" replace />;
  }
  return <Navigate to={first ? `/w/${first.id}/inbox` : "/workspaces/new"} replace />;
}

export function Workspaces({ me }: { me: Me }) {
  return (
    <AccountCard
      title="Your workspaces"
      description="Choose where to work. Each workspace has its own people and settings."
    >
      <ul className="grid gap-2">
        {me.workspaces.map((workspace) => (
          <li key={workspace.id}>
            <Item variant="outline" size="sm" render={<Link to={`/w/${workspace.id}/inbox`} />}>
              <ItemMedia>
                <WorkspaceMark name={workspace.name} kind={workspace.kind} />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="wrap-anywhere">{workspace.name}</ItemTitle>
                <ItemDescription>
                  {kindName[workspace.kind]} · {describeAccess(workspace)}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
              </ItemActions>
            </Item>
          </li>
        ))}
      </ul>
      <LinkButton to="/workspaces/new" variant="outline">
        <Plus aria-hidden data-icon="inline-start" />
        Create workspace
      </LinkButton>
    </AccountCard>
  );
}

const kinds: Array<{ kind: WorkspaceKind; text: string }> = [
  { kind: "team", text: "Invite people to work together." },
  { kind: "private", text: "Only you. Nobody can be invited." },
];

export function NewWorkspace({ me }: { me: Me }) {
  const [workspaceId, setWorkspaceId] = useState(() => crypto.randomUUID());
  const navigate = useNavigate();
  const create = useChange(workspaceId, (input: z.infer<typeof createWorkspaceInput>) =>
    call(endpoints.createWorkspace, { workspaceId }, input),
  );
  const form = useForm<z.infer<typeof createWorkspaceInput>>({
    resolver: zodResolver(createWorkspaceInput),
    defaultValues: { name: "", kind: "team", timeZone: localTimeZone },
  });
  const { errors } = form.formState;
  return (
    <AccountCard
      title="Create workspace"
      description="You will be the owner."
      footer={me.workspaces.length === 0 ? null : <Link to="/workspaces">Your workspaces</Link>}
    >
      <form
        noValidate
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            create.mutate(input, {
              onSuccess: ({ id, kind }) =>
                void navigate(`/w/${id}/${kind === "team" ? "welcome" : "inbox"}`, {
                  replace: true,
                }),
              onError: (error) => {
                if (codeOf(error) === "already_created") {
                  setWorkspaceId(crypto.randomUUID());
                }
              },
            });
          })(event)
        }
      >
        <FieldGroup>
          <FormField label="Name" error={errors.name?.message}>
            {(control) => <Input {...control} {...form.register("name")} autoComplete="off" />}
          </FormField>
          <FieldSet>
            <FieldLegend variant="label">Who is it for?</FieldLegend>
            <Controller
              control={form.control}
              name="kind"
              render={({ field: { value, onChange } }) => (
                <RadioGroup value={value} onValueChange={onChange}>
                  {kinds.map(({ kind, text }) => (
                    <FieldLabel key={kind} htmlFor={`kind-${kind}`}>
                      <Field orientation="horizontal">
                        <FieldContent>
                          <FieldTitle>{kindName[kind]}</FieldTitle>
                          <FieldDescription>{text}</FieldDescription>
                        </FieldContent>
                        <RadioGroupItem value={kind} id={`kind-${kind}`} />
                      </Field>
                    </FieldLabel>
                  ))}
                </RadioGroup>
              )}
            />
          </FieldSet>
          <FormField label="Time zone" error={errors.timeZone?.message}>
            {(control) => (
              <Controller
                control={form.control}
                name="timeZone"
                render={({ field: { value, onChange } }) => (
                  <TimeZonePicker {...control} value={value} onChange={onChange} />
                )}
              />
            )}
          </FormField>
          {create.error ? <ErrorText>{explain(create.error)}</ErrorText> : null}
          <PendingButton type="submit" pending={create.isPending}>
            Create workspace
          </PendingButton>
        </FieldGroup>
      </form>
    </AccountCard>
  );
}
