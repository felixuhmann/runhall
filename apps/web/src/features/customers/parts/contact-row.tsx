import type { ContactSummary } from "@company/shared";
import { Mail, Star, StarOff } from "lucide-react";
import type { ReactNode } from "react";
import { Hint } from "@/components/common/hint";
import { RowMenu } from "@/components/common/row-menu";
import { TextLink } from "@/components/common/text-link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { customerPath } from "@/features/customers/model/address";
import { PersonAvatar } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";
import { DoNotContactBadge } from "./do-not-contact.tsx";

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
          <TextLink
            to={customerPath(workspace.id, { kind: "contact", id })}
            title={name}
            className="truncate"
          >
            {name}
          </TextLink>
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
        <Hint label={`Write to ${email}`}>
          <a
            href={`mailto:${email}`}
            aria-label={`Write to ${name}`}
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          >
            <Mail aria-hidden />
          </a>
        </Hint>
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
