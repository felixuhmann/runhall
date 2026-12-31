import {
  SEARCH_LIMIT,
  byField,
  companyHasWords,
  companyMatches,
  contactHasWords,
  contactMatches,
  customersInOrder,
  domainOfEmail,
} from "@company/shared";
import type { SalesField } from "@company/shared";
import type { z } from "zod";
import { filterOfLabels } from "../../issues/filter-by-name.rules.ts";
import { fieldCalled, filtersCalled } from "../../sales-fields/by-name.rules.ts";
import { FIND_FIELDS, OWN_FIELDS, describeFields } from "../../sales-fields/sales-fields.text.ts";
import { reads } from "../../tools/tool.ts";
import type { Reading } from "../../tools/tool.ts";
import { filterOfPeople } from "../../workspaces/people-by-name.rules.ts";
import { findCustomersTool } from "../customers.schemas.ts";
import type { FoundCustomer } from "../customers.schemas.ts";
import { contactForModel, companyForModel } from "../customers.text.ts";

const answer = (found: Array<FoundCustomer>, own: Array<SalesField>) => ({
  total: found.length,
  ownFields: describeFields(own),
  customers: found.slice(0, SEARCH_LIMIT),
});
/** The same filter and order as in the tables of people. They come before the limit. */
function find(
  { reader, inRecords }: Reading,
  { kind, words = "", order = "name", ...given }: z.output<typeof findCustomersTool.input>,
): Promise<z.output<typeof findCustomersTool.output> | string> {
  return inRecords(async ({ records }) => {
    const me = "userId" in reader ? reader.userId : reader.privateTo;
    const people = (await records.members.list()).map(({ userId, user }) => ({
      userId,
      name: user.name,
    }));
    const owner = filterOfPeople(given.owner ?? [], people, me);
    if (typeof owner === "string") {
      return owner;
    }
    const own = (await records.fields.all()).filter((field) => field.kind === kind);
    const fields = filtersCalled(own, kind, given.fields ?? []);
    if (typeof fields === "string") {
      return fields;
    }
    const field = given.orderField === undefined ? null : fieldCalled(own, kind, given.orderField);
    if (typeof field === "string") {
      return field;
    }
    // Without a field they stay in the order of their names.
    const compare = field ? byField(field) : () => 0;
    if (kind === "contact") {
      if (given.relationship || given.label) {
        return "Only companies have relationship and label. Leave them out, or look for companies.";
      }
      const contact =
        given.doNotContact === undefined
          ? []
          : [given.doNotContact ? ("never" as const) : ("allowed" as const)];
      return answer(
        customersInOrder(await records.contacts.live(), order)
          .filter((row) => contactMatches(row, { owner, contact, fields }, me))
          .filter((row) => contactHasWords(row, words, own))
          .toSorted(compare)
          .map((row) => contactForModel(row, own)),
        own,
      );
    }
    if (given.doNotContact !== undefined) {
      return "Only contacts have doNotContact. Leave it out, or look for contacts.";
    }
    const label = filterOfLabels(given.label ?? [], await records.labels.all());
    if (typeof label === "string") {
      return label;
    }
    // An address says which company it belongs to, also when nobody has it yet.
    const wanted = words.replaceAll(/\S+@\S+/gu, (address) => domainOfEmail(address) ?? address);
    const filter = { owner, label, relationship: given.relationship ?? [], fields };
    return answer(
      customersInOrder(await records.companies.live(), order)
        .filter((row) => companyMatches(row, filter, me))
        .filter((row) => companyHasWords(row, wanted, own))
        .toSorted(compare)
        .map((row) => companyForModel(row, own)),
      own,
    );
  });
}

export const findCustomers = reads({
  setting: {
    title: "Find companies and contacts",
    about: "Finds them by words, owner, relationship, labels and own fields.",
  },
  description: `Finds companies, or the contacts who work there, by name. total says how many there are, and at most 20 come. words must all be somewhere in one: its name, website, line about it, labels or main contact, or the role, company, addresses, phone and link of a contact, or an own field. An email address finds its contact, or with kind company the company of its domain. owner has names of members, me for the one person you work for, or none. relationship and label, by name or none, are of companies, and doNotContact is of contacts. lastContact is the newest call, meeting or email. order is name, or lastContact with the newest first and those without one last. Nobody may write to a contact with doNotContact. ${OWN_FIELDS} ${FIND_FIELDS}`,
  input: findCustomersTool.input,
  run: find,
});
