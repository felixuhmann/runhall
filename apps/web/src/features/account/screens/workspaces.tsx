import { createWorkspaceInput, endpoints } from "@company/shared";
import type { Me } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link, Navigate, useNavigate } from "react-router";
import type { z } from "zod";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { TimeZonePicker, localTimeZone } from "@/components/common/time-zone";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { AccountCard } from "@/features/account/parts/account-frame";
import { WorkspaceMark } from "@/features/people/parts/names";
import { roleName } from "@/features/workspace/model/wording";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";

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
                <WorkspaceMark name={workspace.name} />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="wrap-anywhere">{workspace.name}</ItemTitle>
                <ItemDescription>{roleName[workspace.role]}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
              </ItemActions>
            </Item>
          </li>
        ))}
      </ul>
      <LinkButton icon={Plus} to="/workspaces/new" variant="outline">
        Create workspace
      </LinkButton>
    </AccountCard>
  );
}

export function NewWorkspace({ me }: { me: Me }) {
  const [workspaceId, setWorkspaceId] = useState(() => crypto.randomUUID());
  const navigate = useNavigate();
  const create = useChange(workspaceId, (input: z.infer<typeof createWorkspaceInput>) =>
    call(endpoints.createWorkspace, { workspaceId }, input),
  );
  const form = useForm<z.infer<typeof createWorkspaceInput>>({
    resolver: zodResolver(createWorkspaceInput),
    defaultValues: { name: "", timeZone: localTimeZone },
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
              onSuccess: ({ id }) => void navigate(`/w/${id}/welcome`, { replace: true }),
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
          <PendingButton icon={Plus} type="submit" pending={create.isPending}>
            Create workspace
          </PendingButton>
        </FieldGroup>
      </form>
    </AccountCard>
  );
}
