import { randomUUID } from "node:crypto";
import { createProjectInput, projectKind, projectStatus, uuid } from "@company/shared";
import type { CustomerName } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { noCustomerCalled } from "../../customers/by-name.rules.ts";
import { memberCalled } from "../../tools/people.ts";
import { refused, signerOf } from "../../tools/plan.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { problemsIn } from "../../tools/wording.text.ts";
import { createWithHome } from "../projects.service.ts";
import { propertiesOf, NO_CUSTOMER_HERE } from "../projects.text.ts";

/** The company that a call names by its ID, or why it is not there. */
async function customerCalled(
  { companies }: WorkspaceRecords,
  given: string | null,
): Promise<CustomerName | null | string> {
  if (given === null) {
    return null;
  }
  const { data: id } = uuid.safeParse(given.trim());
  const row = id && (await companies.find(id));
  return row && !row.trashedAt
    ? { id: row.id, name: row.name }
    : noCustomerCalled(given, "company");
}

export const createInput = z.object({
  kind: projectKind,
  name: z.string(),
  summary: z.string().nullable().optional(),
  lead: z.string().nullable().optional(),
  status: projectStatus.optional(),
  start: z.string().nullable().optional(),
  target: z.string().nullable().optional(),
  customer: z.string().nullable().optional(),
});

export async function planNew(
  call: Call,
  {
    kind,
    lead: called = null,
    summary = null,
    status = kind === "project" ? "backlog" : "in_progress",
    start = null,
    target = null,
    customer = null,
    name,
  }: z.output<typeof createInput>,
): Promise<Approvable | string> {
  const lead = called === null ? null : await memberCalled(call, called);
  if (typeof lead === "string") {
    return refused(lead);
  }
  if (kind === "objective" && customer !== null) {
    return refused(NO_CUSTOMER_HERE);
  }
  const company = await customerCalled(call.records, customer);
  if (typeof company === "string") {
    return refused(company);
  }
  const { data, error } = createProjectInput.safeParse({
    id: randomUUID(),
    name,
    summary,
    leadId: lead?.userId ?? null,
    status,
    startOn: start,
    targetOn: target,
    companyId: company?.id ?? null,
  });
  if (error) {
    return refused(problemsIn(error));
  }
  return {
    title: `Create the ${kind} “${data.name}”`,
    content: {
      kind: "fields",
      fields: [
        ...propertiesOf(kind).flatMap((it) =>
          it.name === "Name" ? [] : [{ name: it.name, value: it.say({ ...data, lead, company }) }],
        ),
        { name: "Home page", value: "A new page that everyone can read" },
      ],
    },
    plan: { ids: [...(lead ? [lead.userId] : []), ...(company ? [company.id] : [])] },
    run: async () => {
      const { id, home } = await createWithHome(call.records, signerOf(call), kind, data);
      const project = { kind, id, name: data.name };
      const text = `Created the ${kind} “${data.name}”.`;
      return { output: { text, project, home }, isDone: true };
    },
  };
}
