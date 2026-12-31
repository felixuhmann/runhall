import { createContext } from "react";

/** The record on whose screen someone writes. A dialog that belongs to no record is outside of it. */
export const DraftPlace = createContext<string | null>(null);
