import { api } from "@company/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app/handler.ts";
import { defineHandler } from "../../app/handler.ts";
import { changeCompany, createCompany, listCompanies, readCompany } from "./companies.service.ts";
import {
  changeContact,
  createContact,
  deleteContact,
  listContacts,
  readContact,
} from "./contacts.service.ts";
import { mergeCompanies, mergeContacts, previewMerge } from "./merge.service.ts";
import {
  listTrashedCustomers,
  restoreCompany,
  restoreContact,
  trashCustomer,
} from "./trash.service.ts";

const { companies, contacts, customers } = api;

const aCompany = ({ workspaceId, companyId }: { workspaceId: string; companyId: string }) =>
  ({ workspaceId, kind: "company", id: companyId }) as const;

const aContact = ({ workspaceId, contactId }: { workspaceId: string; contactId: string }) =>
  ({ workspaceId, kind: "contact", id: contactId }) as const;

export const customerRoutes = new Hono<AppEnv>();

customerRoutes.get(
  companies.list.path,
  defineHandler(companies.list)(({ var: { runtime, actor } }, { param }) =>
    listCompanies(runtime, actor, param.workspaceId),
  ),
);
customerRoutes.post(
  companies.create.path,
  defineHandler(companies.create)(({ var: { runtime, actor } }, { param, json }) =>
    createCompany(runtime, actor, param.workspaceId, json),
  ),
);
customerRoutes.get(
  companies.read.path,
  defineHandler(companies.read)(({ var: { runtime, actor } }, { param }) =>
    readCompany(runtime, actor, aCompany(param)),
  ),
);
customerRoutes.patch(
  companies.change.path,
  defineHandler(companies.change)(({ var: { runtime, actor } }, { param, json }) =>
    changeCompany(runtime, actor, aCompany(param), json),
  ),
);
customerRoutes.delete(
  companies.trash.path,
  defineHandler(companies.trash)(({ var: { runtime, actor } }, { param }) =>
    trashCustomer(runtime, actor, aCompany(param)),
  ),
);
customerRoutes.post(
  companies.restore.path,
  defineHandler(companies.restore)(({ var: { runtime, actor } }, { param }) =>
    restoreCompany(runtime, actor, aCompany(param)),
  ),
);
customerRoutes.get(
  companies.previewMerge.path,
  defineHandler(companies.previewMerge)(({ var: { runtime, actor } }, { param }) =>
    previewMerge(runtime, actor, "company", { ...aCompany(param), otherId: param.otherId }),
  ),
);
customerRoutes.post(
  companies.merge.path,
  defineHandler(companies.merge)(({ var: { runtime, actor } }, { param, json }) =>
    mergeCompanies(runtime, actor, { ...aCompany(param), otherId: param.otherId }, json),
  ),
);
customerRoutes.get(
  contacts.list.path,
  defineHandler(contacts.list)(({ var: { runtime, actor } }, { param }) =>
    listContacts(runtime, actor, param.workspaceId),
  ),
);
customerRoutes.post(
  contacts.create.path,
  defineHandler(contacts.create)(({ var: { runtime, actor } }, { param, json }) =>
    createContact(runtime, actor, param.workspaceId, json),
  ),
);
customerRoutes.get(
  contacts.read.path,
  defineHandler(contacts.read)(({ var: { runtime, actor } }, { param }) =>
    readContact(runtime, actor, aContact(param)),
  ),
);
customerRoutes.patch(
  contacts.change.path,
  defineHandler(contacts.change)(({ var: { runtime, actor } }, { param, json }) =>
    changeContact(runtime, actor, aContact(param), json),
  ),
);
customerRoutes.delete(
  contacts.trash.path,
  defineHandler(contacts.trash)(({ var: { runtime, actor } }, { param }) =>
    trashCustomer(runtime, actor, aContact(param)),
  ),
);
customerRoutes.post(
  contacts.restore.path,
  defineHandler(contacts.restore)(({ var: { runtime, actor } }, { param }) =>
    restoreContact(runtime, actor, aContact(param)),
  ),
);
customerRoutes.get(
  contacts.previewMerge.path,
  defineHandler(contacts.previewMerge)(({ var: { runtime, actor } }, { param }) =>
    previewMerge(runtime, actor, "contact", { ...aContact(param), otherId: param.otherId }),
  ),
);
customerRoutes.post(
  contacts.merge.path,
  defineHandler(contacts.merge)(({ var: { runtime, actor } }, { param, json }) =>
    mergeContacts(runtime, actor, { ...aContact(param), otherId: param.otherId }, json),
  ),
);
customerRoutes.delete(
  contacts.delete.path,
  defineHandler(contacts.delete)(({ var: { runtime, actor } }, { param }) =>
    deleteContact(runtime, actor, aContact(param)),
  ),
);
customerRoutes.get(
  customers.listTrash.path,
  defineHandler(customers.listTrash)(({ var: { runtime, actor } }, { param }) =>
    listTrashedCustomers(runtime, actor, param.workspaceId),
  ),
);
