import type { ReactNode } from "react";

/**
 * The text of one thing, then what happened to it. What is known about it stands on the right, and in
 * a narrow window between the two.
 */
export function DetailLayout({
  text,
  properties,
  activity,
}: {
  text: ReactNode;
  properties: ReactNode;
  activity: ReactNode;
}) {
  return (
    <div className="@container h-full overflow-y-auto border-t">
      <div className="grid min-h-full grid-cols-1 @2xl:grid-cols-[minmax(0,1fr)_17rem] @2xl:grid-rows-[auto_1fr]">
        <div className="flex min-w-0 flex-col gap-4 px-4 pt-4 pb-8 md:px-8 md:pt-8">{text}</div>
        <div className="border-y px-4 py-4 @2xl:row-span-2 @2xl:border-y-0 @2xl:border-l @2xl:pt-8">
          {properties}
        </div>
        <div className="min-w-0 px-4 pt-6 pb-16 md:px-8 @2xl:pt-0">{activity}</div>
      </div>
    </div>
  );
}
