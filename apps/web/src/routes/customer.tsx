import { TRASH_DAYS, endpoints } from "@company/shared";
import type { Company, Contact, CustomerKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box, Merge, MoreHorizontal, Plus, Trash2, UserX, Users } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Confirm } from "@/components/confirm";
import { CopyLink } from "@/components/copy-link";
import { IssueLayout } from "@/components/editor/issue-layout";
import { EmptyState, Loaded } from "@/components/feedback";
import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { ProjectTable } from "@/components/projects/project-table";
import { CompanyActivity, ContactActivity } from "@/components/sales/activity";
import { Addresses } from "@/components/sales/addresses";
import { AddContact, CompanyContacts } from "@/components/sales/company-contacts";
import { CompanyDeals, FewDeals, NewCompanyDeal } from "@/components/sales/company-deals";
import { CompanyWork } from "@/components/sales/company-work";
import { ContactTable } from "@/components/sales/customer-table";
import { DeleteContact } from "@/components/sales/delete-contact";
import { MergeDialog } from "@/components/sales/merge-dialog";
import { MissingCustomer } from "@/components/sales/missing-customer";
import { CompanyProperties, ContactProperties } from "@/components/sales/properties";
import { CompanyTitle, ContactTitle } from "@/components/sales/title";
import { Screen } from "@/components/screen";
import { ScreenTabs } from "@/components/screen-tabs";
import { Shown, useKept } from "@/components/shown";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WorkLinks } from "@/components/work-links";
import { WorkThreads } from "@/components/work-threads";
import { useCompanyEdit } from "@/hooks/use-customer-edit";
import { useIssueList } from "@/hooks/use-issue-list";
import { useFields } from "@/hooks/use-fields";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import {
  countCustomers,
  customerPath,
  customerViewName,
  customersPath,
  salesPath,
} from "@/lib/customers";
import { fieldsInTable } from "@/lib/fields";
import { companyQuery, contactQuery, projectsQuery, useChange } from "@/lib/queries";
import { IssueView } from "@/routes/issues";

type Tab = "overview" | "deals" | "projects" | "issues" | "contacts";
const tabs: Array<{ value: Tab; label: string }> = [
  { value: "overview", label: "Overview" },
  { value: "deals", label: "Deals" },
  { value: "projects", label: "Projects" },
  { value: "issues", label: "Issues" },
  { value: "contacts", label: "Contacts" },
];

export function CompanyScreen({ tab }: { tab: Tab }) {
  const { workspace } = useShell();
  const { companyId = "" } = useParams();
  const { fields } = useFields("contact");
  return (
    <Shown
      missing={<MissingCustomer kind="company" id={companyId} />}
      query={useKept(useQuery(companyQuery(workspace.id, companyId)))}
    >
      {(company) => {
        const path = customerPath(workspace.id, { kind: "company", id: company.id });
        if (company.id !== companyId) {
          // It became part of this one.
          return <Navigate to={tab === "overview" ? path : `${path}/${tab}`} replace />;
        }
        const shown = <ScreenTabs base={path} tab={tab} tabs={tabs} />;
        return tab === "issues" ? (
          <CompanyIssues key={company.id} company={company} tabs={shown} />
        ) : tab === "projects" ? (
          <CompanyProjects key={company.id} company={company} tabs={shown} />
        ) : tab === "deals" ? (
          <InTable
            key={company.id}
            company={company}
            tabs={shown}
            add={<NewCompanyDeal company={company} />}
          >
            <CompanyDeals company={company} />
          </InTable>
        ) : tab === "contacts" ? (
          <InTable
            key={company.id}
            company={company}
            tabs={shown}
            add={<AddContact company={company} />}
          >
            {company.contacts.length > 0 ? (
              <ContactTable rows={company.contacts} fields={fieldsInTable(fields, null)} />
            ) : (
              <EmptyState
                icon={Users}
                title="No contacts yet"
                body={`People who work at ${company.name} show up here.`}
              />
            )}
          </InTable>
        ) : (
          <Frame key={company.id} kind="company" customer={company} tools={shown}>
            <IssueLayout
              text={
                <>
                  <CompanyTitle company={company} />
                  <FewDeals company={company} />
                  <CompanyWork company={company} />
                </>
              }
              properties={
                <>
                  <CompanyProperties company={company} />
                  <CompanyContacts company={company} />
                  <CompanyLinks company={company} />
                  <WorkThreads threads={company.threads} />
                </>
              }
              activity={<CompanyActivity company={company} />}
            />
          </Frame>
        );
      }}
    </Shown>
  );
}

interface InTab {
  company: Company;
  tabs: ReactNode;
}

function InTable({
  company,
  tabs: shown,
  add,
  children,
}: InTab & { add: ReactNode; children: ReactNode }) {
  const { workspace } = useShell();
  return (
    <Screen
      isFilled
      title={company.name}
      workspace={workspace.name}
      trail={trailTo(workspace.id, "company")}
      actions={add}
      tools={shown}
    >
      <div className="h-full overflow-y-auto border-t px-4 pb-16">{children}</div>
    </Screen>
  );
}

function CompanyIssues({ company, tabs: shown }: InTab) {
  const { workspace } = useShell();
  return (
    <IssueView
      list={useIssueList()}
      frame={{ title: company.name, trail: trailTo(workspace.id, "company"), tabs: shown }}
    />
  );
}

function CompanyProjects({ company, tabs: shown }: InTab) {
  const { workspace } = useShell();
  const [isAdding, setIsAdding] = useState(false);
  const add = (
    <Button
      size="sm"
      onClick={() => {
        setIsAdding(true);
      }}
    >
      <Plus aria-hidden data-icon="inline-start" />
      New project
    </Button>
  );
  return (
    <Screen
      isFilled
      title={company.name}
      workspace={workspace.name}
      trail={trailTo(workspace.id, "company")}
      actions={add}
      tools={shown}
    >
      <Loaded query={useQuery(projectsQuery(workspace.id))}>
        {(projects) => {
          const own = projects.filter((project) => project.company?.id === company.id);
          return own.length > 0 ? (
            <div className="h-full overflow-y-auto border-t px-4 pb-16">
              <ProjectTable kind="project" rows={own} isOfCompany />
            </div>
          ) : (
            <EmptyState
              icon={Box}
              title="No projects yet"
              body={`Projects show up here when ${company.name} is their customer.`}
            />
          );
        }}
      </Loaded>
      {isAdding ? (
        <NewProjectDialog
          kind="project"
          companyId={company.id}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </Screen>
  );
}

export function ContactScreen() {
  const { workspace } = useShell();
  const { contactId = "" } = useParams();
  return (
    <Shown
      missing={<MissingCustomer kind="contact" id={contactId} />}
      query={useKept(useQuery(contactQuery(workspace.id, contactId)))}
    >
      {(contact) =>
        contact.id === contactId ? (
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
        ) : (
          // They became part of this one.
          <Navigate to={customerPath(workspace.id, { kind: "contact", id: contact.id })} replace />
        )
      }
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

interface Named {
  kind: CustomerKind;
  customer: Company | Contact;
}

const trailTo = (workspaceId: string, kind: CustomerKind) => [
  { label: "Sales", to: salesPath(workspaceId) },
  { label: customerViewName[kind].all, to: customersPath(workspaceId, kind) },
];

function Frame({
  kind,
  customer,
  tools,
  children,
}: Named & { tools?: ReactNode; children: ReactNode }) {
  const { workspace } = useShell();
  return (
    <Screen
      isFilled
      title={customer.name}
      workspace={workspace.name}
      trail={trailTo(workspace.id, kind)}
      actions={<Actions kind={kind} customer={customer} />}
      tools={tools}
    >
      {children}
    </Screen>
  );
}

function Actions({ kind, customer }: Named) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [open, setOpen] = useState<"merge" | "trash" | "delete" | null>(null);
  const { id, name } = customer;
  const along =
    "contacts" in customer
      ? { contact: customer.contacts.length, deal: customer.dealCount }
      : { contact: 0, deal: 0 };
  const count = along.contact + along.deal;
  const trash = useChange(workspace.id, () =>
    kind === "company"
      ? call(endpoints.trashCompany, { workspaceId: workspace.id, companyId: id }, null)
      : call(endpoints.trashContact, { workspaceId: workspace.id, contactId: id }, null),
  );
  const leave = () => void navigate(customersPath(workspace.id, kind), { replace: true });
  const stays =
    kind === "company"
      ? "Its projects and issues stay, without this customer until it is restored. "
      : "";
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
            onClick={() => {
              setOpen("merge");
            }}
          >
            <Merge />
            Merge with another {kind}
          </DropdownMenuItem>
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
      {open === "merge" ? (
        <MergeDialog
          kind={kind}
          customer={customer}
          onClose={() => {
            setOpen(null);
          }}
        />
      ) : null}
      <Confirm
        isOpen={open === "trash"}
        onOpenChange={() => {
          setOpen(null);
        }}
        icon={Trash2}
        title={`Move ${name} to Trash?`}
        body={`${count === 0 ? "" : `${countCustomers(along)} ${count === 1 ? "goes" : "go"} along. `}${stays}You can restore the ${kind} for ${TRASH_DAYS} days.`}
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
