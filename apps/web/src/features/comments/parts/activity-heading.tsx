import type { ComponentProps, Ref } from "react";
import { Follow } from "@/features/comments/parts/follow";

/** Above an activity that people write in, with the way to hear about it. */
export const ActivityHeading = ({
  heading,
  ...follow
}: ComponentProps<typeof Follow> & { heading: Ref<HTMLHeadingElement> }) => (
  <div className="flex min-h-7 items-center justify-between gap-2">
    <h2 ref={heading} tabIndex={-1} className="font-semibold outline-none">
      Activity
    </h2>
    <Follow {...follow} />
  </div>
);
