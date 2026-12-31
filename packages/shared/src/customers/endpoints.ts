import { z } from "zod";
import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import {
  changeCompanyInput,
  changeContactInput,
  company,
  companySummary,
  contact,
  contactSummary,
  createCompanyInput,
  createContactInput,
  trashedCustomer,
} from "./customer.ts";
import { mergeInput, mergePreview } from "./merge.ts";

const companyPath = `${workspacePath}/companies/:companyId` as const;
const contactPath = `${workspacePath}/contacts/:contactId` as const;
const ofCompany = inWorkspace.extend({ companyId: id });
const ofContact = inWorkspace.extend({ contactId: id });
const ofTwoCompanies = ofCompany.extend({ otherId: id });
const ofTwoContacts = ofContact.extend({ otherId: id });

export const companies = {
  /** Without those in Trash, by name. */
  list: {
    method: "GET",
    path: `${workspacePath}/companies`,
    param: inWorkspace,
    response: z.array(companySummary),
  },
  /**
   * A repeated request gives the company as it is now. Answers `already_known` with the company that
   * has the domain, also one in Trash, `already_created` when the ID is of one in Trash, and
   * `invalid` when the owner is no member or a label does not exist.
   */
  create: {
    method: "POST",
    path: `${workspacePath}/companies`,
    param: inWorkspace,
    json: createCompanyInput,
    response: company,
  },
  read: { method: "GET", path: companyPath, param: ofCompany, response: company },
  /**
   * Answers `changed_elsewhere` when what it changes is no longer `from`. Choosing what already
   * applies changes nothing. Answers `already_known` when another company has the domain of the new
   * website, and `invalid` when the owner, the main contact, the label or the page is not there.
   */
  change: {
    method: "PATCH",
    path: companyPath,
    param: ofCompany,
    json: changeCompanyInput,
    response: company,
  },
  /** Moves the company to Trash, with its contacts and deals that are not there yet. */
  trash: { method: "DELETE", path: companyPath, param: ofCompany, response: nothing },
  /** Brings back the contacts and deals that it took along, and no others. */
  restore: { method: "POST", path: `${companyPath}/restore`, param: ofCompany, response: company },

  /**
   * What two companies become when `otherId` goes into this one. Answers `invalid` for one and the
   * same. The ID of one that was merged leads to the one that stayed, here and in `company`.
   */
  previewMerge: {
    method: "GET",
    path: `${companyPath}/merge/:otherId`,
    param: ofTwoCompanies,
    response: mergePreview,
  },
  /**
   * For good. Two that are one already stay as they are. Answers `changed_elsewhere` when a property
   * changed since the preview, and `invalid` when `take` has one that is not to choose.
   */
  merge: {
    method: "POST",
    path: `${companyPath}/merge/:otherId`,
    param: ofTwoCompanies,
    json: mergeInput,
    response: company,
  },
} as const satisfies Contracts;

export const contacts = {
  /** Without those in Trash, by name. */
  list: {
    method: "GET",
    path: `${workspacePath}/contacts`,
    param: inWorkspace,
    response: z.array(contactSummary),
  },
  /**
   * A repeated request gives the contact as it is now. Instead of a new company it takes the one that
   * has the domain of the address. Answers `already_known` with the contact that has an address, or
   * with that company when it is in Trash. Otherwise it answers as `companies.create` does.
   */
  create: {
    method: "POST",
    path: `${workspacePath}/contacts`,
    param: inWorkspace,
    json: createContactInput,
    response: contact,
  },
  read: { method: "GET", path: contactPath, param: ofContact, response: contact },
  /** The answers of `companies.change`. `already_known` names the contact that has the address. */
  change: {
    method: "PATCH",
    path: contactPath,
    param: ofContact,
    json: changeContactInput,
    response: contact,
  },
  /** Moves the contact to Trash. */
  trash: { method: "DELETE", path: contactPath, param: ofContact, response: nothing },
  restore: { method: "POST", path: `${contactPath}/restore`, param: ofContact, response: contact },
  /** As those of companies. */
  previewMerge: {
    method: "GET",
    path: `${contactPath}/merge/:otherId`,
    param: ofTwoContacts,
    response: mergePreview,
  },
  merge: {
    method: "POST",
    path: `${contactPath}/merge/:otherId`,
    param: ofTwoContacts,
    json: mergeInput,
    response: contact,
  },
  /** For good, also from the history of others, and whether it is in Trash or not. */
  delete: { method: "DELETE", path: `${contactPath}/now`, param: ofContact, response: nothing },
} as const satisfies Contracts;

export const customers = {
  /** Companies, contacts and deals, the last one first. */
  listTrash: {
    method: "GET",
    path: `${workspacePath}/customers/trash`,
    param: inWorkspace,
    response: z.array(trashedCustomer),
  },
} as const satisfies Contracts;
