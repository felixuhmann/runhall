import { can } from "@company/shared";
import type { Invitation, Member, ReadRole } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { parseAsBoolean, parseAsStringLiteral, useQueryState } from "nuqs";
import type { ReactNode } from "react";
import { Loaded } from "@/components/common/feedback";
import { OptionSelect } from "@/components/common/option-select";
import { Screen } from "@/components/common/screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PersonAvatar } from "@/features/people/parts/names";
import { peopleQuery } from "@/features/workspace/api/queries";
import { InvitationMenu } from "@/features/workspace/components/invitation-menu";
import { InviteDialog } from "@/features/workspace/components/invite-dialog";
import { MemberMenu } from "@/features/workspace/components/member-menu";
import { filterPeople, peopleFilters } from "@/features/workspace/model/people";
import { roleName } from "@/features/workspace/model/wording";
import { useShell } from "@/hooks/use-shell";

const show = parseAsStringLiteral(peopleFilters.map(({ value }) => value)).withDefault("all");

export function Members() {
  const { workspace } = useShell();
  const query = useQuery(peopleQuery(workspace.id));
  const [filter, setFilter] = useQueryState("show", show);
  const [isInviting, setIsInviting] = useQueryState("invite", parseAsBoolean.withDefault(false));
  const isManager = can(workspace.role, "people.manage");
  return (
    <Screen
      title="Teammates"
      actions={
        isManager ? (
          <Button size="sm" onClick={() => void setIsInviting(true)}>
            <UserPlus aria-hidden data-icon="inline-start" />
            Invite
          </Button>
        ) : null
      }
    >
      <Loaded query={query}>
        {(people) => {
          const { members, invitations } = filterPeople(people, filter);
          return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <OptionSelect
                  aria-label="Show"
                  options={peopleFilters}
                  value={filter}
                  onChange={(value) => void setFilter(value)}
                />
                <p className="text-sm text-muted-foreground">
                  {people.seats.used} of {people.seats.limit} seats used
                </p>
              </div>
              <Table>
                <TableCaption className="sr-only">People in {workspace.name}</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((member) => (
                    <MemberRow key={member.userId} member={member} readRoles={people.readRoles} />
                  ))}
                  {invitations.map((invitation) => (
                    <InvitationRow key={invitation.id} invitation={invitation} />
                  ))}
                  {members.length + invitations.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center">
                        Nobody matches this filter.
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
              {isManager ? (
                <InviteDialog
                  isOpen={isInviting}
                  onOpenChange={(isOpen) => void setIsInviting(isOpen)}
                  seatsLeft={people.seats.limit - people.seats.used}
                />
              ) : null}
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

function PersonRow({
  name,
  note,
  email,
  role,
  menu,
}: {
  name: string;
  note?: string;
  email: string;
  role: string;
  menu: ReactNode;
}) {
  return (
    <TableRow>
      <TableCell>
        <span className="flex items-center gap-2">
          <PersonAvatar name={name} />
          <span className="max-w-48 truncate font-medium">{name}</span>
          {note ? <Badge variant="secondary">{note}</Badge> : null}
        </span>
      </TableCell>
      <TableCell className="max-w-64 truncate">{email}</TableCell>
      <TableCell className="max-w-64 truncate" title={role}>
        {role}
      </TableCell>
      <TableCell className="text-right">{menu}</TableCell>
    </TableRow>
  );
}

function MemberRow({ member, readRoles }: { member: Member; readRoles: Array<ReadRole> }) {
  const { me, workspace } = useShell();
  const { name, email, role, userId } = member;
  const isSelf = userId === me.user.id;
  const readable = readRoles.filter(({ memberIds }) => memberIds.includes(userId));
  return (
    <PersonRow
      name={name}
      {...(isSelf ? { note: "You" } : {})}
      email={email}
      role={[roleName[role], ...readable.map((readRole) => readRole.name)].join(", ")}
      menu={
        can(workspace.role, "people.manage") ? <MemberMenu member={member} isSelf={isSelf} /> : null
      }
    />
  );
}

function InvitationRow({ invitation }: { invitation: Invitation }) {
  const { workspace } = useShell();
  const { email, role, status } = invitation;
  return (
    <PersonRow
      name={email}
      note={status === "expired" ? "Expired" : "Pending"}
      email={email}
      role={roleName[role]}
      menu={
        can(workspace.role, "people.manage") ? <InvitationMenu invitation={invitation} /> : null
      }
    />
  );
}
