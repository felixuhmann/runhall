import { can, endpoints } from "@company/shared";
import type { Invitation, Member } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { useState } from "react";
import { Link } from "react-router";
import { Avatar } from "@/components/brand";
import { Confirm } from "@/components/confirm";
import { ErrorText, Loaded, Notice } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { call } from "@/lib/api";
import { explainInvite, roleName } from "@/lib/messages";
import { filterPeople, peopleFilters } from "@/lib/people";
import { peopleQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

const show = parseAsStringLiteral(peopleFilters.map(({ value }) => value)).withDefault("all");

export function Teammates() {
  const { me, workspace } = useShell();
  const query = useQuery(peopleQuery(workspace.id));
  const [filter, setFilter] = useQueryState("show", show);
  const [notice, setNotice] = useState("");
  const isManager = can(workspace, "people.manage");
  return (
    <Loaded query={query}>
      {(people) => {
        const { members, invitations } = filterPeople(people, filter);
        return (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <Heading title="Teammates" workspace={workspace.name} />
                <p className="mt-2 text-muted wrap-anywhere">
                  {people.seats.used} of {people.seats.limit} seats used · {workspace.name}
                </p>
              </div>
              {isManager ? (
                <Link to={`/w/${workspace.id}/teammates/invite`} className={buttonVariants()}>
                  Invite teammate
                </Link>
              ) : null}
            </div>
            {notice ? <Notice>{notice}</Notice> : null}
            <div className="mt-10 max-w-60">
              <Select
                aria-label="Show"
                value={filter}
                onChange={(event) => void setFilter(show.parse(event.target.value))}
              >
                {peopleFilters.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <table role="table" className="mt-8 block">
              <caption className="sr-only">People in {workspace.name}</caption>
              <thead role="rowgroup" className="sr-only md:not-sr-only md:block">
                <tr role="row" className={`${rowGrid} pb-4 text-left text-sm text-muted`}>
                  <th role="columnheader" scope="col" className="col-span-4 font-normal">
                    Name
                  </th>
                  <th role="columnheader" scope="col" className="col-span-5 font-normal">
                    Email
                  </th>
                  <th role="columnheader" scope="col" className="col-span-3 font-normal">
                    Role or status
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="block">
                {members.map((member) => (
                  <MemberRow
                    key={member.userId}
                    member={member}
                    to={`/w/${workspace.id}/teammates/${member.userId}`}
                    isSelf={member.userId === me.user.id}
                  />
                ))}
                {invitations.map((invitation) => (
                  <tr key={invitation.email} role="row" className={rowGrid}>
                    <td role="cell" className={nameCell}>
                      <Avatar name={invitation.email} />
                      <span className="text-muted">
                        Invited as {roleName[invitation.role].toLowerCase()}
                      </span>
                    </td>
                    <td role="cell" className={emailCell}>
                      {invitation.email}
                    </td>
                    <td role="cell" className={statusCell}>
                      <span className={invitation.status === "expired" ? "text-warning" : ""}>
                        {invitation.status === "expired" ? "Expired" : "Pending"}
                      </span>
                      {isManager ? (
                        <InvitationActions
                          workspaceId={workspace.id}
                          invitation={invitation}
                          onDone={setNotice}
                        />
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {members.length + invitations.length === 0 ? (
              <p className="py-10 text-muted">Nobody matches this filter.</p>
            ) : null}
          </>
        );
      }}
    </Loaded>
  );
}

const rowGrid =
  "relative grid gap-x-4 gap-y-1 border-b border-border py-5 md:grid-cols-12 md:items-center md:py-6";
const nameCell = "flex min-w-0 items-center gap-4 md:col-span-4";
const emailCell = "min-w-0 pl-13 text-nav text-muted wrap-anywhere md:col-span-5 md:pl-0";
const statusCell = "min-w-0 pl-13 text-nav md:col-span-3 md:pl-0";

function MemberRow({ member, to, isSelf }: { member: Member; to: string; isSelf: boolean }) {
  return (
    <tr role="row" className={`${rowGrid} hover:bg-panel`}>
      <td role="cell" className={nameCell}>
        <Avatar name={member.name} self={isSelf} />
        <span className="min-w-0">
          <Link
            to={to}
            className="rounded-sm text-heading wrap-anywhere after:absolute after:inset-0"
          >
            {member.name}
          </Link>
          {isSelf ? <span className="ml-2 text-sm text-muted">You</span> : null}
        </span>
      </td>
      <td role="cell" className={emailCell}>
        {member.email}
      </td>
      <td role="cell" className={`${statusCell} flex items-center justify-between`}>
        {roleName[member.role]}
        <ChevronRight aria-hidden className="size-4 text-muted" />
      </td>
    </tr>
  );
}

function InvitationActions({
  workspaceId,
  invitation,
  onDone,
}: {
  workspaceId: string;
  invitation: Invitation;
  onDone: (notice: string) => void;
}) {
  const { email, id: invitationId } = invitation;
  const resend = useChange(workspaceId, () =>
    call(endpoints.resendInvitation, { workspaceId, invitationId }, null),
  );
  const revoke = useChange(workspaceId, () =>
    call(endpoints.revokeInvitation, { workspaceId, invitationId }, null),
  );
  return (
    <>
      <div className="flex flex-wrap gap-x-5">
        <Button
          variant="link"
          pending={resend.isPending}
          onClick={() => {
            resend.mutate(undefined, {
              onSuccess: () => {
                onDone(`A new invitation was sent to ${email}. The earlier link stopped working.`);
              },
            });
          }}
        >
          Send again
        </Button>
        <Confirm
          trigger="Revoke"
          title="Revoke this invitation?"
          body={`The link sent to ${email} will stop working.`}
          action="Revoke invitation"
          mutation={revoke}
          onDone={() => {
            onDone(`The invitation to ${email} was revoked.`);
          }}
        />
      </div>
      {resend.error ? <ErrorText>{explainInvite(resend.error)}</ErrorText> : null}
    </>
  );
}
