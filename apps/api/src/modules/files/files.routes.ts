import { api, FILE_NAME_HEADER } from "@company/shared";
import { Hono } from "hono";
import { defineHandler } from "../../app/handler.ts";
import type { AppEnv } from "../../app/handler.ts";
import { Problem } from "../../platform/problem.ts";
import { downloadFile, uploadFile } from "./files.service.ts";

const { files } = api;

function decodeName(header = "") {
  try {
    return decodeURIComponent(header);
  } catch {
    return "";
  }
}

export const fileRoutes = new Hono<AppEnv>();

fileRoutes.put(
  files.upload.path,
  defineHandler(files.upload)(async ({ req, var: { runtime, actor } }, { param }) => {
    const name = decodeName(req.header(FILE_NAME_HEADER));
    if (!name) {
      throw new Problem("invalid");
    }
    const content = new Uint8Array(await req.arrayBuffer());
    return await uploadFile(runtime, actor, param, { name, content });
  }),
);
fileRoutes.get(
  files.download.path,
  defineHandler(files.download)(async (c, { param }) => {
    const { runtime, actor } = c.var;
    const { disposition, content } = await downloadFile(runtime, actor, param);
    // A file can hold a page with scripts. No browser shows this as one, whatever is in it.
    return c.body(content, 200, {
      "content-type": "application/octet-stream",
      "content-disposition": disposition,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
      "cache-control": "private, no-store",
    });
  }),
);
