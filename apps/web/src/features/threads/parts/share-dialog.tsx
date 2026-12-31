import { endpoints } from "@company/shared";
import type { ShareInput, SharePreview, Thread } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { File, Users } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { agentsQuery } from "@/features/agents/api/queries";
import { conversationQuery } from "@/features/chat/api/queries";
import { conversationPath, writerIn } from "@/features/chat/model/conversations";
import { AgentFace } from "@/features/people/parts/names";
import { sharePreviewQuery, threadsKey } from "@/features/threads/api/queries";
import {
  chosenIn,
  decideAll,
  isIncluded,
  isUndecided,
  publishedIn,
} from "@/features/threads/model/sharing";
import type { Decisions } from "@/features/threads/model/sharing";
import { explainShare } from "@/features/threads/model/wording";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatNames } from "@/lib/format/names";
import { formatSize } from "@/lib/format/numbers";
import { formatInstant } from "@/lib/format/time";

/** Copies an Only me thread into a new Shared one, once its person has looked at what goes along. */
export function ShareThreadDialog({
  workspaceId,
  thread,
  onClose,
  finalFocus,
}: {
  workspaceId: string;
  thread: Thread;
  onClose: () => void;
  finalFocus: false | (() => HTMLElement | null);
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const agents = useQuery(agentsQuery(workspaceId));
  const offered = (agents.data ?? []).filter(
    ({ access, canUse }) => access.kind === "public" && canUse,
  );
  const [picked, setPicked] = useState<string | null>(null);
  const agent = offered.find(({ id }) => id === (picked ?? thread.agent.id));
  const query = sharePreviewQuery(workspaceId, thread.id, agent?.id ?? "");
  const preview = useQuery({ ...query, enabled: agent !== undefined });
  // Everything goes along until someone decides otherwise.
  const [decided, setDecided] = useState<Decisions>();
  const [files, setFiles] = useState<ReadonlySet<string>>(new Set());
  const [sent, setSent] = useState<ShareInput>();
  const { data } = preview;
  // The list of agents can be older than what stands below it.
  const options = offered.map((it) => (it.id === data?.agent.id ? { ...it, ...data.agent } : it));
  const decisions = decided ?? decideAll(data?.messages ?? [], true);
  const chosen = data && chosenIn(data, decisions, files);

  const share = useMutation({
    mutationFn: (input: ShareInput) =>
      call(endpoints.share, { workspaceId, conversationId: thread.id }, input),
    onSuccess: async (copy) => {
      client.setQueryData(conversationQuery(workspaceId, copy.id).queryKey, copy);
      void client.invalidateQueries({ queryKey: threadsKey(workspaceId) });
      onClose();
      await navigate(conversationPath(workspaceId, copy.agent.id, copy.id));
    },
    onError: async (error) => {
      if (codeOf(error) === undefined) {
        // It may have worked. Only the same request finds that out.
        return;
      }
      setSent(undefined);
      if (codeOf(error) === "changed_elsewhere") {
        setDecided(decisions);
        await preview.refetch();
      }
    },
  });
  const isFixed = share.isPending || sent !== undefined;

  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!share.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent
        finalFocus={finalFocus}
        className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>Share with workspace</DialogTitle>
          <DialogDescription>
            This copies messages into a new Shared thread in {workspace.name}. The original stays
            with you.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (chosen) {
              const { name: _, ...rest } = chosen;
              const input = sent ?? { id: crypto.randomUUID(), ...rest };
              setSent(input);
              share.mutate(input);
            }
          }}
        >
          <div className="-mx-4 grid min-h-0 content-start gap-4 overflow-y-auto overscroll-contain px-4 py-1">
            {agents.error ? (
              <ErrorText>{explain(agents.error)}</ErrorText>
            ) : agents.data && offered.length === 0 ? (
              <p>
                Only a public agent can have a Shared thread, and there is none here that you can
                use.
              </p>
            ) : (
              <FormField label="Agent">
                {(control) => (
                  <Select
                    items={options.map(({ id, name }) => ({ value: id, label: name }))}
                    value={agent?.id ?? null}
                    disabled={isFixed}
                    onValueChange={(next) => {
                      share.reset();
                      // What another agent shows for the first time stays out until someone looks.
                      if (data) {
                        setDecided(decisions);
                      }
                      setPicked(next);
                    }}
                  >
                    <SelectTrigger {...control} className="w-full">
                      <SelectValue className="min-w-0" placeholder="Choose a public agent" />
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false}>
                      {options.map(({ id, name, face }) => (
                        <SelectItem key={id} value={id} label={name}>
                          <AgentFace face={face} />
                          <span className="truncate">{name}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </FormField>
            )}
            {agent === undefined ? null : preview.error ? (
              <ErrorText>{explain(preview.error)}</ErrorText>
            ) : data ? (
              <>
                <Facts preview={data} name={chosen?.name} />
                <Messages
                  preview={data}
                  decisions={decisions}
                  files={files}
                  isFixed={isFixed}
                  onDecide={setDecided}
                  onFiles={setFiles}
                />
              </>
            ) : (
              <Skeleton className="h-48" />
            )}
          </div>
          {share.error ? <ErrorText>{explainShare(share.error)}</ErrorText> : null}
          <DialogFooter className="shrink-0">
            <DialogClose render={<Button variant="outline" />} disabled={share.isPending}>
              Cancel
            </DialogClose>
            <PendingButton
              icon={Users}
              type="submit"
              pending={share.isPending}
              disabled={!chosen || preview.isFetching || preview.error !== null}
            >
              Share with workspace
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const Fact = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="grid gap-0.5 sm:grid-cols-[7rem_1fr] sm:gap-3">
    <dt className="text-muted-foreground">{title}</dt>
    <dd className="min-w-0 wrap-anywhere">{children}</dd>
  </div>
);

const NAMES_SHOWN = 8;

function Facts({
  preview: { agent, people, model, messages },
  name,
}: {
  preview: SharePreview;
  name: string | undefined;
}) {
  const names = people.map((person) => person.name);
  const more = names.length - NAMES_SHOWN;
  const removed = messages.reduce((sum, { linksRemoved }) => sum + linksRemoved, 0);
  return (
    <>
      <dl className="grid gap-2">
        <Fact title="Who can read it">
          {`Everyone who can use ${agent.name}: `}
          {formatNames(more > 0 ? [...names.slice(0, NAMES_SHOWN), `${more} more`] : names)}
        </Fact>
        <Fact title="Name">{name ?? "Nothing is included yet"}</Fact>
        <Fact title="Model">
          {model ? `${model.model} answers here` : "Whoever writes first picks one"}
        </Fact>
      </dl>
      <Alert role="note">
        <AlertDescription>
          {removed > 0
            ? `${removed === 1 ? "1 link was" : `${removed} links were`} removed, because ${agent.name} cannot open what ${removed === 1 ? "it leads" : "they lead"} to. `
            : ""}
          Runhall does not find private words that a message quotes. Leave out what should stay with
          you.
        </AlertDescription>
      </Alert>
    </>
  );
}

function Messages({
  preview,
  decisions,
  files,
  isFixed,
  onDecide,
  onFiles,
}: {
  preview: SharePreview;
  decisions: Decisions;
  files: ReadonlySet<string>;
  isFixed: boolean;
  onDecide: (decisions: Decisions) => void;
  onFiles: (files: ReadonlySet<string>) => void;
}) {
  const { messages, names } = preview;
  const count = publishedIn(preview, decisions, files).length;
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="mr-auto">
          {count} of {messages.length} {messages.length === 1 ? "message" : "messages"}
        </p>
        {[
          { label: "Include all", isAll: true },
          { label: "Leave out all", isAll: false },
        ].map(({ label, isAll }) => (
          <Button
            key={label}
            type="button"
            variant="outline"
            size="sm"
            disabled={isFixed}
            onClick={() => {
              onDecide(decideAll(messages, isAll));
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <ul aria-label="Messages" className="divide-y rounded-lg border">
        {messages.map((message) => (
          <MessageRow
            key={message.position}
            message={message}
            writer={writerIn(names, message)}
            isIncluded={isIncluded(decisions, message)}
            isNew={isUndecided(decisions, message)}
            files={files}
            isFixed={isFixed}
            onInclude={(isAlong) => {
              const { position, text } = message;
              onDecide(new Map(decisions).set(position, { text, isIncluded: isAlong }));
            }}
            onFile={(id, isAlong) => {
              const next = new Set(files);
              if (isAlong) {
                next.add(id);
              } else {
                next.delete(id);
              }
              onFiles(next);
            }}
          />
        ))}
      </ul>
    </div>
  );
}

/** Three lines are about this long in the narrowest dialog. A shorter text is always whole. */
const SHORT = 110;

function MessageRow({
  message: { text, at, files: offered, linksRemoved },
  writer,
  isIncluded: isAlong,
  isNew,
  files,
  isFixed,
  onInclude,
  onFile,
}: {
  message: SharePreview["messages"][number];
  writer: string;
  isIncluded: boolean;
  /** Whether nobody has decided about it as it is now. */
  isNew: boolean;
  files: ReadonlySet<string>;
  isFixed: boolean;
  onInclude: (isIncluded: boolean) => void;
  onFile: (id: string, isIncluded: boolean) => void;
}) {
  const [isWhole, setIsWhole] = useState(false);
  const isLong = text.length > SHORT || text.split("\n").length > 3;
  return (
    <li className="grid min-w-0 gap-1.5 p-3">
      <label className="flex items-start gap-2.5">
        <Checkbox
          checked={isAlong}
          disabled={isFixed}
          onCheckedChange={onInclude}
          className="mt-0.5"
        />
        <span className="min-w-0 flex-1 wrap-anywhere">
          <span className="font-medium">{writer}</span>
          <span className="text-muted-foreground"> · {formatInstant(at)}</span>
        </span>
        {isNew ? <Badge variant="outline">New or changed</Badge> : null}
      </label>
      <div className="grid min-w-0 justify-items-start gap-1.5 pl-6.5">
        {text === "" ? null : (
          <p
            className={`wrap-anywhere whitespace-pre-wrap ${isLong && !isWhole ? "line-clamp-3" : ""} ${isAlong ? "" : "text-muted-foreground"}`}
          >
            {text}
          </p>
        )}
        {isLong ? (
          <Button
            type="button"
            variant="link"
            size="xs"
            className="px-0"
            aria-expanded={isWhole}
            onClick={() => {
              setIsWhole(!isWhole);
            }}
          >
            {isWhole ? "Show less" : "Show all"}
          </Button>
        ) : null}
        {linksRemoved > 0 ? (
          <p className="text-xs text-muted-foreground">
            {linksRemoved === 1 ? "1 link removed" : `${linksRemoved} links removed`}
          </p>
        ) : null}
        {offered.map(({ id, name, size }) => (
          <label key={id} className="flex max-w-full items-center gap-2.5">
            <Checkbox
              checked={isAlong && files.has(id)}
              disabled={isFixed || !isAlong}
              onCheckedChange={(isChecked) => {
                onFile(id, isChecked);
              }}
            />
            <File aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 wrap-anywhere">{name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{formatSize(size)}</span>
          </label>
        ))}
      </div>
    </li>
  );
}
