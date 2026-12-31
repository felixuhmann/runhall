import { workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { searchInput, searchResults } from "./search.ts";

export const searchEndpoints = {
  /**
   * The pages and threads the caller can open that fit the words or the meaning of the query. A POST
   * keeps what people search for out of server logs.
   */
  search: {
    method: "POST",
    path: `${workspacePath}/search`,
    input: searchInput,
    output: searchResults,
  },
} as const satisfies Endpoints;
