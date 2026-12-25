import { zodResolver } from "@hookform/resolvers/zod";
import { createWorkspaceInput, endpoints } from "@company/shared";
import type { Me, WorkspaceKind } from "@company/shared";
import { Check, ChevronRight, Lock, Plus, Settings2, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import type { z } from "zod";
import { WorkspaceTile } from "@/components/brand";
import { ErrorText } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { BackLink } from "@/components/layout";
import { TimeZoneSelect, localTimeZone } from "@/components/time-zone";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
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
  const [search] = useSearchParams();
  const current = search.get("from");
  return (
    <>
      <Heading title="Your workspaces" />
      <p className="mt-3 text-muted">
        Choose where to work. Each workspace has its own people and settings.
      </p>
      <ul className="mt-10 grid gap-3 border-b border-border pb-6">
        {me.workspaces.map((workspace) => {
          const isCurrent = workspace.id === current;
          return (
            <li key={workspace.id}>
              <Link
                to={`/w/${workspace.id}/inbox`}
                aria-current={isCurrent ? "true" : undefined}
                className="flex items-center gap-5 rounded-xl px-3 py-4 hover:bg-panel aria-current:bg-accent-faint"
              >
                <WorkspaceTile workspace={workspace} />
                <span className="min-w-0 grow">
                  <span className="block text-heading wrap-anywhere">{workspace.name}</span>
                  <span className="block text-sm text-muted">
                    {kindName[workspace.kind]} · {describeAccess(workspace)}
                  </span>
                </span>
                {isCurrent ? (
                  <span className="flex items-center gap-4 text-sm text-accent">
                    Current
                    <Check aria-hidden className="size-4" />
                  </span>
                ) : (
                  <ChevronRight aria-hidden className="size-4 text-muted" />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      <Link
        to="/workspaces/new"
        className="mt-6 inline-flex min-h-10 items-center gap-4 rounded-sm px-3 text-accent underline-offset-4 hover:underline"
      >
        <Plus aria-hidden className="size-4" />
        Create workspace
      </Link>
      {me.installation ? (
        <Link
          to="/installation"
          className="flex min-h-10 items-center gap-4 rounded-sm px-3 text-accent underline-offset-4 hover:underline"
        >
          <Settings2 aria-hidden className="size-4" />
          Installation settings
        </Link>
      ) : null}
      <p className="mt-16 flex items-center gap-3 text-sm text-muted">
        <Lock aria-hidden className="size-4" />
        Only you can see this list.
      </p>
    </>
  );
}

const kinds: Array<{ kind: WorkspaceKind; icon: LucideIcon; text: string }> = [
  { kind: "team", icon: Users, text: "Invite people to work together." },
  { kind: "private", icon: Lock, text: "Only you. Nobody can be invited." },
];

export function NewWorkspace({ me }: { me: Me }) {
  const [workspaceId, setWorkspaceId] = useState(() => crypto.randomUUID());
  const navigate = useNavigate();
  const create = useChange(workspaceId, (input: z.infer<typeof createWorkspaceInput>) =>
    call(endpoints.createWorkspace, { workspaceId }, input),
  );
  const form = useForm({
    resolver: zodResolver(createWorkspaceInput),
    defaultValues: { name: "", kind: "team" as const, timeZone: localTimeZone },
  });
  const { errors } = form.formState;
  const isFirst = me.workspaces.length === 0;
  return (
    <>
      {isFirst ? null : <BackLink to="/workspaces">Your workspaces</BackLink>}
      <Heading title="Create workspace" />
      <form
        noValidate
        className="mt-10 grid gap-8"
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
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="sr-only">Who is it for?</legend>
          {kinds.map(({ kind, icon: Icon, text }) => (
            <label
              key={kind}
              htmlFor={`kind-${kind}`}
              className="group cursor-pointer rounded-xl border border-border p-5 has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
            >
              <span className="flex justify-between">
                <Icon aria-hidden className="size-5 text-muted group-has-checked:text-accent" />
                <input
                  id={`kind-${kind}`}
                  type="radio"
                  value={kind}
                  className="size-4 accent-accent outline-none"
                  {...form.register("kind")}
                />
              </span>
              <span className="mt-4 block text-heading">{kindName[kind]}</span>
              <span className="mt-2 block text-nav text-muted">{text}</span>
            </label>
          ))}
        </fieldset>
        <Field label="Workspace name" error={errors.name?.message}>
          {(control) => <Input {...control} {...form.register("name")} autoComplete="off" />}
        </Field>
        <Field label="Time zone" error={errors.timeZone?.message}>
          {(control) => (
            <TimeZoneSelect {...control} {...form.register("timeZone")} current={localTimeZone} />
          )}
        </Field>
        <p>You will be the owner.</p>
        {create.error ? <ErrorText>{explain(create.error)}</ErrorText> : null}
        <div className="flex flex-wrap items-center justify-between gap-4">
          {isFirst ? null : (
            <Link to="/workspaces" className={buttonVariants({ variant: "outline" })}>
              Cancel
            </Link>
          )}
          <Button type="submit" pending={create.isPending}>
            <Plus aria-hidden className="size-4" />
            Create workspace
          </Button>
        </div>
      </form>
    </>
  );
}
