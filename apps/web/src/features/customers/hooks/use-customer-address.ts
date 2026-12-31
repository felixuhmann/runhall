import { useQueryStates } from "nuqs";
import { companyAddress, contactAddress, list } from "@/features/customers/model/address";

export const useCompanyAddress = () => useQueryStates(companyAddress);
export const useContactAddress = () => useQueryStates(contactAddress);
export const useCustomerView = () => useQueryStates({ view: list.view })[0].view;
