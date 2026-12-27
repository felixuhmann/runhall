import { z } from "zod";

export const settings = z
  .object({
    COMPUTER_KEY: z.string().min(32),
    SLEEP_AFTER_SECONDS: z.coerce.number().positive(),
    DOWNLOAD_SECONDS: z.coerce.number().positive(),
    DOWNLOAD_BYTES: z.coerce.number().int().positive(),
    TAKEOVER_SECONDS: z.coerce.number().positive(),
  })
  .parse(process.env);
