import type { ContactSummary } from "@company/shared";
import { Mail, Star, StarOff } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { RowMenu } from "@/components/common/row-menu";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { DoNotContactBadge } from "@/features/customers/components/customer-table";
import { customerPath } from "@/features/customers/model/customers";
import { PersonAvatar } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";

/** Someone with their role, and how to write to them. */
export function ContactRow({
  contact: { id, name, role, emails, doNotContact },
  isMain,
  children,
}: {
  contact: ContactSummary;
  isMain: boolean;
  children?: ReactNode;
}) {
  const { workspace } = useShell();
  const [email] = emails;
  return (
    <li className="flex min-h-10 items-center gap-2">
      <PersonAvatar name={name} />
      <div className="grid min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <Link
            to={customerPath(workspace.id, { kind: "contact", id })}
            title={name}
            className="truncate rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {name}
          </Link>
          {isMain ? <Badge variant="secondary">Main</Badge> : null}
        </span>
        {role ? (
          <span title={role} className="truncate text-xs text-muted-foreground">
            {role}
          </span>
        ) : null}
        {doNotContact ? (
          <span>
            <DoNotContactBadge />
          </span>
        ) : null}
      </div>
      {email !== undefined && !doNotContact ? (
        <a
          href={`mailto:${email}`}
          aria-label={`Write to ${name}`}
          title={email}
          className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        >
          <Mail aria-hidden />
        </a>
      ) : null}
      {children}
    </li>
  );
}

export const ContactMenu = ({
  contact: { id, name },
  isMain,
  onMain,
  children,
}: {
  contact: ContactSummary;
  isMain: boolean;
  onMain: (contactId: string | null) => void;
  /** More to do with them. */
  children?: ReactNode;
}) => (
  <RowMenu name={name}>
    {isMain ? (
      <DropdownMenuItem
        onClick={() => {
          onMain(null);
        }}
      >
        <StarOff />
        Remove as main contact
      </DropdownMenuItem>
    ) : (
      <DropdownMenuItem
        onClick={() => {
          onMain(id);
        }}
      >
        <Star />
        Make main contact
      </DropdownMenuItem>
    )}
    {children}
  </RowMenu>
);
