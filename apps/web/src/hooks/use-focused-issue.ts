import type { ArrangedGroup, IssueSummary } from "@company/shared";
import { useEffect, useEffectEvent, useRef } from "react";
import type { FocusEvent } from "react";
import { flushSync } from "react-dom";

interface Place {
  id: string;
  group: string;
  /** Among everything the list shows. */
  index: number;
}

/**
 * The issue that the keyboard is on. It is a link, so Tab and Enter work as everywhere. When the issue
 * moves to another group or leaves the list, the keyboard goes with it or to the one that took its place.
 */
export function useFocusedIssue(
  groups: Array<ArrangedGroup>,
  /** Draws an issue that is not there yet. `above` counts those of the groups before. */
  reveal: (group: ArrangedGroup, index: number, above: number) => void,
) {
  const element = useRef<HTMLDivElement>(null);
  const last = useRef<Place | null>(null);
  const isInside = useRef(false);
  const everything = () => {
    let above = 0;
    return groups.flatMap((group) => {
      const before = above;
      above += group.issues.length;
      return group.issues.map((issue, index) => ({ issue, group, index, above: before }));
    });
  };
  const linkOf = (id: string, group: string) =>
    [...(element.current?.querySelectorAll<HTMLElement>(`[data-issue="${id}"]`) ?? [])].find(
      (link) => link.closest<HTMLElement>("[data-group]")?.dataset.group === group,
    );
  const placeOf = (target: Element | null): Place | null => {
    const id = target?.closest<HTMLElement>("[data-row]")?.dataset.row;
    const group = target?.closest<HTMLElement>("[data-group]")?.dataset.group;
    const index = everything().findIndex(
      (each) => each.issue.id === id && each.group.key === group,
    );
    return id && group && index !== -1 ? { id, group, index } : null;
  };
  const go = (index: number, options?: FocusOptions) => {
    const target = everything()[index];
    if (target) {
      flushSync(() => {
        reveal(target.group, target.index, target.above);
      });
      linkOf(target.issue.id, target.group.key)?.focus(options);
    }
  };

  const follow = useEffectEvent(() => {
    const { current } = last;
    if (current && isInside.current && document.activeElement === document.body) {
      const all = everything();
      const same = all.findIndex(
        ({ issue, group }) => issue.id === current.id && group.key === current.group,
      );
      const moved = same === -1 ? all.findIndex(({ issue }) => issue.id === current.id) : same;
      queueMicrotask(() => {
        go(moved === -1 ? Math.min(current.index, all.length - 1) : moved);
      });
    }
  });
  useEffect(() => {
    follow();
  }, [groups]);

  return {
    main: {
      ref: element,
      onFocus: ({ target }: FocusEvent) => {
        isInside.current = true;
        last.current = placeOf(target) ?? last.current;
      },
      // React says nothing when it takes the element away itself.
      onBlur: () => {
        isInside.current = false;
      },
    },
    focused: (): IssueSummary | undefined => {
      const place = placeOf(document.activeElement);
      return place ? everything()[place.index]?.issue : undefined;
    },
    move: (step: 1 | -1) => {
      const place = placeOf(document.activeElement);
      go(place ? place.index + step : (last.current?.index ?? 0));
    },
  };
}
