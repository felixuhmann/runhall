import { useState } from "react";
import { codeOf } from "@/lib/api/refusal";

/** The ID of something new. It stays for every try, so that sending again after a lost answer makes one. */
export function useRetryId() {
  const [id, setId] = useState(() => crypto.randomUUID());
  const renew = () => {
    setId(crypto.randomUUID());
  };
  return {
    id,
    renew,
    /** For a refusal. The next try makes another one when an earlier one already made this. */
    renewIfTaken: (error: unknown) => {
      if (codeOf(error) === "already_created") {
        renew();
      }
    },
  };
}
