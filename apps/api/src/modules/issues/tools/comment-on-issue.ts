import { randomUUID } from "node:crypto";
import { createCommentInput, withNames } from "@company/shared";
import { z } from "zod";
import { textNaming } from "../../tools/people.ts";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { problemsIn, ended, listOf } from "../../tools/wording.text.ts";
import { issueCalled } from "../by-name.service.ts";
import { addComment } from "../comments.service.ts";

const commentInput = z.object({
  issue: z.string(),
  text: z.string(),
  replyTo: z.string().optional(),
});

async function planComment(
  call: Call,
  { issue: name, text, replyTo }: z.output<typeof commentInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const row = await issueCalled(records, name, true);
  if (typeof row === "string") {
    return refused(row);
  }
  const written = await textNaming(call, text);
  if (typeof written === "string") {
    return refused(written);
  }
  const { ids, names, nameOf: memberName } = written;
  const { data: body, error } = createCommentInput.shape.body.safeParse(written.body);
  if (error) {
    return refused(problemsIn(error));
  }
  const { comments, nameOf } = await records.comments.list(row.id);
  const answered = comments.find(({ id }) => id === replyTo);
  // Replies are one level deep, so an answer to one stands below the same comment.
  const first = comments.find(({ id }) => id === (answered?.parentId ?? replyTo));
  if (replyTo !== undefined && !(answered?.body && first?.body)) {
    return refused("The comment in replyTo is not there. Read the issue again.");
  }
  const { number, key, title } = row;
  return {
    title: `Comment on ${key} “${title}”`,
    content: {
      kind: "fields",
      fields: [
        ...(answered?.body
          ? [{ name: `Answers ${answered.by.name}`, value: withNames(answered.body, nameOf) }]
          : []),
        { name: "Comment", value: withNames(body, memberName) },
      ],
    },
    plan: { ids },
    run: async () => {
      const id = randomUUID();
      await addComment(records, signerOf(call), row.id, {
        id,
        parentId: first?.id ?? null,
        body,
      });
      const told = names.length > 0 ? ` and mentioned ${listOf(names)}` : "";
      const text = ended(`Commented on ${key}${told}`);
      return saved({ text, issue: { number, key, title } }, id);
    },
  };
}

export const commentOnIssue = writes({
  setting: { title: "Comment on issues", about: "Writes comments under its own name." },
  description:
    "Writes a comment on an issue under your name. issue is its key, such as FOR-12. text is Markdown. @ before the name of a member, such as @Ana, puts the comment in that person's inbox. To answer a comment, give its id from read_issue as replyTo. Everyone in the workspace and every agent can read the comment, also when you work in an Only me thread, so leave out what only the person you work for should know.",
  input: commentInput,
  ...prepared(planComment),
});
