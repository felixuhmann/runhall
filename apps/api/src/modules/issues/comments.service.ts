import { mentionedIn } from "@company/shared";
import type {
  CreateCommentInput,
  EditCommentInput,
  FollowInput,
  Issue,
  ReadIssueInput,
} from "@company/shared";
import type { Signer } from "../../database/actors.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { describeNow, liveIssue } from "./issues.service.ts";
import type { IssueRow, Target } from "./issues.service.ts";
import { Problem } from "../../platform/problem.ts";
import type { Actor, Runtime } from "../../app/runtime.ts";

type CommentTarget = Target & { commentId: string };

/**
 * Takes the lock of the issue before it reads anything. So comments, news and who follows change one
 * after another, and nothing lands on an issue that just went to Trash.
 */
const onIssue = <T>(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
  work: (entry: Entry, row: IssueRow) => Promise<T>,
): Promise<T> =>
  enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    await entry.records.issues.lock(number);
    return work(entry, await liveIssue(entry, number));
  });

/** Needs either workspace lock, so that nobody named here can go in between. */
export async function checkPeople(records: WorkspaceRecords, named: Array<string>) {
  const members = new Set((await records.members()).map(({ userId }) => userId));
  if (!named.every((id) => members.has(id))) {
    throw new Problem("invalid");
  }
}

/**
 * Adds a comment, which its author and whoever it names follow from then on. Needs the lock of the
 * issue and its row as it is under that lock, so of two requests with one ID the second finds the
 * comment. That comes before every check, because what it names can have gone since. Returns the
 * agents that the comment names, who do not hear of it here, or null when it was there already.
 */
export async function addComment(
  records: WorkspaceRecords,
  by: Signer,
  issueId: string,
  { id, parentId, body }: CreateCommentInput,
): Promise<Array<string> | null> {
  const { comments } = records;
  const known = await comments.find(issueId, id);
  if (known?.authorId === by.id) {
    return null;
  }
  if (known) {
    throw new Problem("already_created");
  }
  if (parentId !== null) {
    const parent = await comments.find(issueId, parentId);
    if (!parent || parent.body === null) {
      throw new Problem("not_found");
    }
    if (parent.parentId !== null) {
      throw new Problem("invalid");
    }
  }
  const { person = [], agent = [] } = Object.groupBy(mentionedIn(body), ({ kind }) => kind);
  const named = person.map((it) => it.id);
  await checkPeople(records, named);
  const position = await comments.nextNews(issueId);
  await comments.add({
    id,
    issueId,
    parentId,
    authorId: by.id,
    runId: by.runId,
    body,
    named,
    position,
  });
  await comments.follow(issueId, [by.id, ...named], position - 1);
  return agent.map((it) => it.id);
}

async function ownComment(
  { comments }: WorkspaceRecords,
  actor: Actor,
  issueId: string,
  id: string,
) {
  const comment = await comments.find(issueId, id);
  if (!comment) {
    throw new Problem("not_found");
  }
  if (comment.authorId !== actor.id) {
    throw new Problem("forbidden");
  }
  return comment;
}

export const editComment = (
  runtime: Runtime,
  actor: Actor,
  { commentId, ...target }: CommentTarget,
  { body }: EditCommentInput,
): Promise<Issue> =>
  onIssue(runtime, actor, target, async (entry, { id }) => {
    const comment = await ownComment(entry.records, actor, id, commentId);
    if (comment.body === null) {
      throw new Problem("not_found");
    }
    if (comment.body !== body) {
      await entry.records.comments.edit(id, commentId, body);
    }
    return describeNow(entry, target.number);
  });

export const deleteComment = (
  runtime: Runtime,
  actor: Actor,
  { commentId, ...target }: CommentTarget,
): Promise<Issue> =>
  onIssue(runtime, actor, target, async (entry, { id }) => {
    await ownComment(entry.records, actor, id, commentId);
    await entry.records.comments.remove(id, commentId);
    return describeNow(entry, target.number);
  });

export const followIssue = (
  runtime: Runtime,
  actor: Actor,
  target: Target,
  { following }: FollowInput,
): Promise<Issue> =>
  onIssue(runtime, actor, target, async (entry, { id, news }) => {
    await entry.records.comments.setFollowing(id, actor.id, following, news);
    return describeNow(entry, target.number);
  });

export const readIssueNews = (
  runtime: Runtime,
  actor: Actor,
  target: Target,
  { through }: ReadIssueInput,
): Promise<null> =>
  onIssue(runtime, actor, target, async ({ records }, { id, news }) => {
    await records.comments.read(id, actor.id, Math.min(through, news));
    return null;
  });
