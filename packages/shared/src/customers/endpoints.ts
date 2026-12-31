import { z } from "zod";
import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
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

export const customersEndpoints = {
  /** Without those in Trash, by name. */
  companies: {
    method: "GET",
    path: `${workspacePath}/companies`,
    input: nothing,
    output: z.array(companySummary),
  },
  /**
   * A repeated request gives the company as it is now. Answers `already_known` with the company that
   * has the domain, also one in Trash, `already_created` when the ID is of one in Trash, and
   * `invalid` when the owner is no member or a label does not exist.
   */
  createCompany: {
    method: "POST",
    path: `${workspacePath}/companies`,
    input: createCompanyInput,
    output: company,
  },
  company: { method: "GET", path: companyPath, input: nothing, output: company },
  /**
   * Answers `changed_elsewhere` when what it changes is no longer `from`. Choosing what already
   * applies changes nothing. Answers `already_known` when another company has the domain of the new
   * website, and `invalid` when the owner, the main contact, the label or the page is not there.
   */
  changeCompany: { method: "PATCH", path: companyPath, input: changeCompanyInput, output: company },
  /** Moves the company to Trash, with its contacts and deals that are not there yet. */
  trashCompany: { method: "DELETE", path: companyPath, input: nothing, output: nothing },
  /** Brings back the contacts and deals that it took along, and no others. */
  restoreCompany: {
    method: "POST",
    path: `${companyPath}/restore`,
    input: nothing,
    output: company,
  },

  /**
   * What two companies become when `otherId` goes into this one. Answers `invalid` for one and the
   * same. The ID of one that was merged leads to the one that stayed, here and in `company`.
   */
  previewCompanyMerge: {
    method: "GET",
    path: `${companyPath}/merge/:otherId`,
    input: nothing,
    output: mergePreview,
  },
  /**
   * For good. Two that are one already stay as they are. Answers `changed_elsewhere` when a property
   * changed since the preview, and `invalid` when `take` has one that is not to choose.
   */
  mergeCompanies: {
    method: "POST",
    path: `${companyPath}/merge/:otherId`,
    input: mergeInput,
    output: company,
  },

  /** Without those in Trash, by name. */
  contacts: {
    method: "GET",
    path: `${workspacePath}/contacts`,
    input: nothing,
    output: z.array(contactSummary),
  },
  /**
   * A repeated request gives the contact as it is now. Instead of a new company it takes the one that
   * has the domain of the address. Answers `already_known` with the contact that has an address, or
   * with that company when it is in Trash. Otherwise it answers as `createCompany` does.
   */
  createContact: {
    method: "POST",
    path: `${workspacePath}/contacts`,
    input: createContactInput,
    output: contact,
  },
  contact: { method: "GET", path: contactPath, input: nothing, output: contact },
  /** The answers of `changeCompany`. `already_known` names the contact that has the address. */
  changeContact: { method: "PATCH", path: contactPath, input: changeContactInput, output: contact },
  /** Moves the contact to Trash. */
  trashContact: { method: "DELETE", path: contactPath, input: nothing, output: nothing },
  restoreContact: {
    method: "POST",
    path: `${contactPath}/restore`,
    input: nothing,
    output: contact,
  },
  /** As those of companies. */
  previewContactMerge: {
    method: "GET",
    path: `${contactPath}/merge/:otherId`,
    input: nothing,
    output: mergePreview,
  },
  mergeContacts: {
    method: "POST",
    path: `${contactPath}/merge/:otherId`,
    input: mergeInput,
    output: contact,
  },
  /** For good, also from the history of others, and whether it is in Trash or not. */
  deleteContact: { method: "DELETE", path: `${contactPath}/now`, input: nothing, output: nothing },

  /** Companies, contacts and deals, the last one first. */
  trashedCustomers: {
    method: "GET",
    path: `${workspacePath}/customers/trash`,
    input: nothing,
    output: z.array(trashedCustomer),
  },
} as const satisfies Endpoints;
