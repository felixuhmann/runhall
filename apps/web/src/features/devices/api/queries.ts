import { api } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** The caller’s own. They go offline without telling anyone, so an open list keeps asking. */
export const devicesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "devices"],
    queryFn: ({ signal }) => call(api.devices.list, { param: { workspaceId } }, { signal }),
    refetchInterval: 3000,
  });

/** A computer that asks to be connected. */
export const deviceRequestQuery = (requestId: string) =>
  queryOptions({
    queryKey: ["device-request", requestId],
    queryFn: ({ signal }) => call(api.devices.readRequest, { param: { requestId } }, { signal }),
  });
