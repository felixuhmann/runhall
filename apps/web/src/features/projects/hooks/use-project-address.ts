import { useQueryStates } from "nuqs";
import { address } from "@/features/projects/model/address";

export const useProjectAddress = () => useQueryStates(address);
