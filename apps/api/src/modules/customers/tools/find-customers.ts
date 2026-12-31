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
import { describeFields } from "../../sales-fields/sales-fields.text.ts";
import type { Reading } from "../../tools/tool.ts";
import { filterOfPeople } from "../../workspaces/people-by-name.rules.ts";
import type { findCustomersTool, FoundCustomer } from "../customers.schemas.ts";
import { contactForModel, companyForModel } from "../customers.text.ts";

const answer = (found: Array<FoundCustomer>, own: Array<SalesField>) => ({
  total: found.length,
  ownFields: describeFields(own),
  customers: found.slice(0, SEARCH_LIMIT),
});
/** The same filter and order as in the tables of people. They come before the limit. */
export function findCustomers(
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
