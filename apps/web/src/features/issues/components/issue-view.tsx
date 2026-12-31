import { Plus } from "lucide-react";
import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { Loaded } from "@/components/common/feedback";
import { Hint } from "@/components/common/hint";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { IssueDialogs } from "@/features/issues/components/issue-dialogs";
import { IssueBoard, IssueList } from "@/features/issues/components/issue-groups";
import { MissingView, NoIssues } from "@/features/issues/components/no-issues";
import { SelectionBar } from "@/features/issues/components/selection-bar";
import { Toolbar } from "@/features/issues/components/toolbar";
import { useIssueItems } from "@/features/issues/hooks/use-issue-items";
import type { Asked } from "@/features/issues/hooks/use-issue-items";
import { useIssueKeys } from "@/features/issues/hooks/use-issue-keys";
import type { ShownIssues } from "@/features/issues/hooks/use-issue-list";
import { isWithinScope, issuesPath, withoutFilters } from "@/features/issues/model/address";
import { hasFilter, titleOf } from "@/features/issues/model/arrangement";
import { ViewActions } from "@/features/views/parts/view-actions";
import { useShell } from "@/hooks/use-shell";

/** The issues of a view. `frame` stands around those of a project or a company, or the follow-ups. */
export function IssueView({
  list,
  frame,
}: {
  list: ShownIssues;
  frame?: Pick<ComponentProps<typeof Screen>, "title" | "trail"> & {
    tabs?: ReactNode;
    /** Stands behind the issues while nobody filters them, and can add one of a deal. */
    end?: (add: (dealId: string) => void) => ReactNode;
  };
}) {
  const { workspace } = useShell();
  const { address, isThere, savedView, change: changeAddress, query } = list;
  const [asked, setAsked] = useState<Asked | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const shown = useIssueItems(list, asked, setAsked);
  const { items, groups, selection, isClosed } = shown;
  const isBoard = address.layout === "board";
  const add = () => {
    setAsked({ kind: "add" });
  };
  useIssueKeys(shown, {
    onAdd: add,
    onFilter: () => {
      setIsFilterOpen(true);
    },
    onSwitchLayout: () => {
      changeAddress({ layout: isBoard ? "list" : "board" });
    },
  });
  const end = hasFilter(address)
    ? null
    : frame?.end?.((dealId) => {
        setAsked({ kind: "add", dealId });
      });
  const create = address.fromSales ? "New follow-up" : "New issue";
  const Groups = isBoard ? IssueBoard : IssueList;
  return (
    <>
      <Screen
        isFilled
        title={titleOf(address, savedView)}
        trail={[{ label: "Issues", to: issuesPath(workspace.id) }]}
        {...(frame && { title: frame.title, trail: frame.trail })}
        actions={
          <Hint label={create} shortcut="c">
            <Button size="sm" onClick={add}>
              <Plus aria-hidden data-icon="inline-start" />
              {create}
            </Button>
          </Hint>
        }
        tools={
          <>
            {frame?.tabs}
            {isThere ? (
              <Toolbar list={list} isFilterOpen={isFilterOpen} onFilterOpen={setIsFilterOpen}>
                {isWithinScope(address) ? null : (
                  <ViewActions
                    list={list}
                    onSave={() => {
                      setAsked({ kind: "save view", kept: list.keep() });
                    }}
                  />
                )}
              </Toolbar>
            ) : null}
          </>
        }
      >
        <div className="flex h-full flex-col">
          <div className="min-h-0 flex-1" {...shown.keyboard.main}>
            <Loaded query={query}>
              {() => {
                if (!isThere) {
                  return <MissingView />;
                }
                return shown.isEmpty && !end ? (
                  <NoIssues
                    address={address}
                    onClearFilters={() => {
                      changeAddress(withoutFilters(address));
                    }}
                  />
                ) : (
                  <Groups
                    groups={groups}
                    items={items}
                    isClosed={isClosed}
                    onAdd={(key) => {
                      setAsked({ kind: "add", within: { group: address.group, key } });
                    }}
                    end={end}
                  />
                );
              }}
            </Loaded>
          </div>
          {selection.issues.length > 0 ? (
            <SelectionBar issues={selection.issues} items={items} onClear={selection.clear} />
          ) : null}
        </div>
      </Screen>
      {asked ? (
        <IssueDialogs
          asked={asked}
          list={list}
          edits={shown}
          onClose={() => {
            // One that is closed while it saves is done later, when another can be open.
            setAsked((now) => (now === asked ? null : now));
          }}
        />
      ) : null}
    </>
  );
}
