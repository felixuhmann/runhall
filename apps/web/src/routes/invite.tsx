import { zodResolver } from "@hookform/resolvers/zod";
import { can, endpoints, inviteInput, memberRole } from "@company/shared";
import type { Invitation } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Mail, UserRound } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Link } from "react-router";
import type { z } from "zod";
import { ErrorText, Loaded } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { BackLink, Panel } from "@/components/layout";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { call } from "@/lib/api";
import { explainInvite, formatInstant, roleAccess, roleName } from "@/lib/messages";
import { peopleQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

export function Invite() {
  const { workspace } = useShell();
  const query = useQuery(peopleQuery(workspace.id));
  const [sent, setSent] = useState<Invitation>();
  const teammates = `/w/${workspace.id}/teammates`;
  if (!can(workspace, "people.manage")) {
    return (
      <>
        <BackLink to={teammates}>Teammates</BackLink>
        <Heading title="Invite a teammate" workspace={workspace.name} />
        <p className="mt-3 text-muted">Your role does not allow this. Ask the owner or an admin.</p>
      </>
    );
  }
  return (
    <>
      <BackLink to={teammates}>Teammates</BackLink>
      {sent ? (
        <InvitationSent
          invitation={sent}
          onAgain={() => {
            setSent(undefined);
          }}
        />
      ) : (
        <Loaded query={query}>
          {({ seats }) => <InviteForm seatsLeft={seats.limit - seats.used} onSent={setSent} />}
        </Loaded>
      )}
    </>
  );
}

function InviteForm({
  seatsLeft,
  onSent,
}: {
  seatsLeft: number;
  onSent: (invitation: Invitation) => void;
}) {
  const { workspace } = useShell();
  const invite = useChange(workspace.id, (input: z.infer<typeof inviteInput>) =>
    call(endpoints.invite, { workspaceId: workspace.id }, input),
  );
  const form = useForm({
    resolver: zodResolver(inviteInput),
    defaultValues: { email: "", role: "member" as const },
  });
  const role = useWatch({ control: form.control, name: "role" });
  const { errors } = form.formState;
  return (
    <>
      <Heading title="Invite a teammate" workspace={workspace.name} />
      <p className="mt-3 text-muted">
        One invitation per address. {seatsLeft === 1 ? "1 seat" : `${seatsLeft} seats`} left.
      </p>
      <form
        noValidate
        className="mt-10"
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            invite.mutate(input, { onSuccess: onSent });
          })(event)
        }
      >
        <div className="grid gap-8">
          <Field label="Work email" error={errors.email?.message} beside>
            {(control) => (
              <Input {...control} {...form.register("email")} type="email" autoComplete="off" />
            )}
          </Field>
          <Field label="Role" error={errors.role?.message} beside>
            {(control) => (
              <Select {...control} {...form.register("role")}>
                {memberRole.options.map((option) => (
                  <option key={option} value={option}>
                    {roleName[option]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Panel icon={UserRound} title={`What ${role === "admin" ? "an admin" : "a member"} can do`}>
          {roleAccess[role]}
        </Panel>
        {invite.error ? <ErrorText>{explainInvite(invite.error)}</ErrorText> : null}
        <div className="mt-10 flex flex-wrap gap-3">
          <Button type="submit" pending={invite.isPending}>
            Send invitation
          </Button>
          <Link
            to={`/w/${workspace.id}/teammates`}
            className={buttonVariants({ variant: "outline" })}
          >
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}

function InvitationSent({ invitation, onAgain }: { invitation: Invitation; onAgain: () => void }) {
  const { workspace } = useShell();
  return (
    <>
      <Heading title="Invitation sent" workspace={workspace.name} />
      <p className="mt-3 text-muted wrap-anywhere">{invitation.email}</p>
      <Panel icon={Mail} title={`Waiting for ${invitation.email}`}>
        {roleName[invitation.role]} · Expires {formatInstant(invitation.expiresAt)}
      </Panel>
      <div className="mt-10 flex flex-wrap gap-3">
        <Link to={`/w/${workspace.id}/teammates`} className={buttonVariants()}>
          Back to teammates
        </Link>
        <Button variant="outline" onClick={onAgain}>
          Invite someone else
        </Button>
      </div>
    </>
  );
}
