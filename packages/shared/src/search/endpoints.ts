import { inWorkspace, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { searchInput, searchResults } from "./search.ts";

export const search = {
  /**
   * The pages and threads the caller can open that fit the words or the meaning of the query. A POST
   * keeps what people search for out of server logs.
   */
  find: {
    method: "POST",
    path: `${workspacePath}/search`,
    param: inWorkspace,
    json: searchInput,
    response: searchResults,
  },
} as const satisfies Contracts;
