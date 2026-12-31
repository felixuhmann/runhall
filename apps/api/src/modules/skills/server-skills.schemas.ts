import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { parse } from "yaml";
import { z } from "zod";
import { checkPaths, skillPath } from "./markdown.rules.ts";

const resource = z.object({
  uri: z.string().max(4096),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
  size: z.int().nonnegative(),
});
export type Resource = z.infer<typeof resource>;

export const manifest = z.object({
  uri: z.url().max(4096),
  frontmatter: z
    .object({
      name: z
        .string()
        .max(64)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
      description: z.string().min(1).max(1024),
    })
    .catchall(z.json()),
  resources: z.array(resource).min(1).max(512),
});
export type Manifest = z.infer<typeof manifest>;

/** A resource URI is a key on this server. It is never a URL to fetch. */
export function filesOf({ uri, frontmatter, resources }: Manifest) {
  const root = uri.slice(0, -"SKILL.md".length);
  if (
    /[?#\\]|%2f|%25/iu.test(uri) ||
    decodeURIComponent(uri)
      .split("/")
      .some((part) => part === "." || part === "..") ||
    !uri.endsWith("/" + frontmatter.name + "/SKILL.md") ||
    !resources.some((file) => file.uri === uri) ||
    resources.reduce((sum, file) => sum + file.size, 0) > 16 * 1024 * 1024
  ) {
    throw new Error("Invalid skill manifest");
  }
  const files = resources.map((file) => {
    const relative = file.uri.slice(root.length);
    if (!file.uri.startsWith(root) || /[?#]|%2f|%25/iu.test(relative)) {
      throw new Error("Invalid skill path");
    }
    return { ...file, path: skillPath(decodeURIComponent(relative)) };
  });
  checkPaths(files);
  return files;
}

export function checkedBytes(file: Resource, bytes: Uint8Array) {
  if (
    file.size !== bytes.length ||
    file.digest !== "sha256:" + createHash("sha256").update(bytes).digest("hex")
  ) {
    throw new Error("The file changed");
  }
  return bytes;
}

/** No import repairs. Even fields Runhall ignores must agree with the announced skill. */
export function serverBody(skill: Manifest, text: string) {
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(text);
  if (
    !match?.[1] ||
    !isDeepStrictEqual(
      parse(match[1], { maxAliasCount: 0, logLevel: "error", stringKeys: true }),
      skill.frontmatter,
    )
  ) {
    throw new Error("The skill description changed");
  }
  return text.slice(match[0].length);
}
