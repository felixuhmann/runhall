import { TRASH_DAYS, endpoints } from "@company/shared";
import type { Company, Contact, CustomerKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal, Trash2, UserX } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Confirm } from "@/components/confirm";
import { CopyLink } from "@/components/copy-link";
import { IssueLayout } from "@/components/editor/issue-layout";
import { EmptyState, Loading, Unavailable } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { CompanyActivity, ContactActivity } from "@/components/sales/activity";
import { Addresses } from "@/components/sales/addresses";
import { CompanyContacts } from "@/components/sales/company-contacts";
import { DeleteContact } from "@/components/sales/delete-contact";
import { CompanyProperties, ContactProperties } from "@/components/sales/properties";
import { RestoreCustomer } from "@/components/sales/restore-customer";
import { CompanyTitle, ContactTitle } from "@/components/sales/title";
import { Screen } from "@/components/screen";
import { Shown, useKept } from "@/components/shown";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WorkLinks } from "@/components/work-links";
import { useCompanyEdit } from "@/hooks/use-customer-edit";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { customerPath, customerViewName, customersPath, salesPath } from "@/lib/customers";
import { companyQuery, contactQuery, trashedCustomersQuery, useChange } from "@/lib/queries";

export function CompanyScreen() {
  const { workspace } = useShell();
  const { companyId = "" } = useParams();
  return (
    <Shown
      missing={<Missing kind="company" id={companyId} />}
      query={useKept(useQuery(companyQuery(workspace.id, companyId)))}
    >
      {(company) => (
        <Frame key={company.id} kind="company" customer={company}>
          <IssueLayout
            text={<CompanyTitle company={company} />}
            properties={
              <>
                <CompanyProperties company={company} />
                <CompanyContacts company={company} />
                <CompanyLinks company={company} />
              </>
            }
            activity={<CompanyActivity company={company} />}
          />
        </Frame>
      )}
    </Shown>
  );
}

export function ContactScreen() {
  const { workspace } = useShell();
  const { contactId = "" } = useParams();
  return (
    <Shown
      missing={<Missing kind="contact" id={contactId} />}
      query={useKept(useQuery(contactQuery(workspace.id, contactId)))}
    >
      {(contact) => (
        <Frame key={contact.id} kind="contact" customer={contact}>
          <IssueLayout
            text={<ContactTitle contact={contact} />}
            properties={
              <>
                <ContactProperties contact={contact} />
                <Addresses contact={contact} />
              </>
            }
            activity={<ContactActivity contact={contact} />}
          />
        </Frame>
      )}
    </Shown>
  );
}

function CompanyLinks({ company }: { company: Company }) {
  const { workspace } = useShell();
  return (
    <WorkLinks
      name={company.name}
      links={company.links}
      edit={useCompanyEdit(company)}
      unlink={(id) =>
        call(
          endpoints.changeCompany,
          { workspaceId: workspace.id, companyId: company.id },
          { property: "unlink", id },
        )
      }
    />
  );
}

/** What is in Trash can come back. The rest is out of reach. */
function Missing({ kind, id }: { kind: CustomerKind; id: string }) {
  const { workspace } = useShell();
  const { data, isPending } = useQuery(trashedCustomersQuery(workspace.id));
  const trashed = data?.find((each) => each.id === id && each.kind === kind);
  return (
    <Screen>
      {trashed ? (
        <EmptyState
          icon={Trash2}
          title={<Heading title={`${trashed.name} is in Trash`} />}
          body={
            kind === "company"
              ? "The contacts that went along come back with it."
              : "Everything about this contact is still there."
          }
        >
          <RestoreCustomer customer={trashed} />
        </EmptyState>
      ) : isPending ? (
        <Loading />
      ) : (
        <Unavailable workspace={workspace} />
      )}
    </Screen>
  );
}

interface Named {
  kind: CustomerKind;
  customer: Company | Contact;
}

function Frame({ kind, customer, children }: Named & { children: ReactNode }) {
  const { workspace } = useShell();
  return (
    <Screen
      isFilled
      title={customer.name}
      workspace={workspace.name}
      trail={[
        { label: "Sales", to: salesPath(workspace.id) },
        { label: customerViewName[kind].all, to: customersPath(workspace.id, kind) },
      ]}
      actions={<Actions kind={kind} customer={customer} />}
    >
      {children}
    </Screen>
  );
}

function Actions({ kind, customer }: Named) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [open, setOpen] = useState<"trash" | "delete" | null>(null);
  const { id, name } = customer;
  const count = "contacts" in customer ? customer.contacts.length : 0;
  const trash = useChange(workspace.id, () =>
    kind === "company"
      ? call(endpoints.trashCompany, { workspaceId: workspace.id, companyId: id }, null)
      : call(endpoints.trashContact, { workspaceId: workspace.id, contactId: id }, null),
  );
  const leave = () => void navigate(customersPath(workspace.id, kind), { replace: true });
  const along =
    count === 0 ? "" : `Its ${count === 1 ? "contact goes" : `${count} contacts go`} along. `;
  return (
    <>
      <CopyLink path={customerPath(workspace.id, { kind, id })} />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              setOpen("trash");
            }}
          >
            <Trash2 />
            Move to Trash
          </DropdownMenuItem>
          {kind === "contact" ? (
            <DropdownMenuItem
              variant="destructive"
              onClick={() => {
                setOpen("delete");
              }}
            >
              <UserX />
              Delete now
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <Confirm
        isOpen={open === "trash"}
        onOpenChange={() => {
          setOpen(null);
        }}
        icon={Trash2}
        title={`Move ${name} to Trash?`}
        body={`${along}You can restore the ${kind} for ${TRASH_DAYS} days.`}
        action="Move to Trash"
        mutation={trash}
        onDone={() => {
          toast.success(`${name} is in Trash.`);
          leave();
        }}
      />
      {kind === "contact" ? (
        <DeleteContact
          contact={customer}
          isOpen={open === "delete"}
          onOpenChange={() => {
            setOpen(null);
          }}
          onDone={leave}
        />
      ) : null}
    </>
  );
}
