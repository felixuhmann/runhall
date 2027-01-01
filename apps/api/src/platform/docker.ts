import { request as httpRequest } from "node:http";
import { json, text } from "node:stream/consumers";
import { CONTROL_PORT } from "@company/computer";
import { z } from "zod";

/** Docker 25 and everything newer speaks this. */
const VERSION = "/v1.44";
/** Milliseconds without a byte. Docker takes up to 15 seconds to stop a container. */
const SILENCE = 60_000;
const FINGERPRINT = "runhall.fingerprint";

const container = z.object({
  Config: z.object({ Labels: z.record(z.string(), z.string()) }),
  State: z.object({ Running: z.boolean() }),
  NetworkSettings: z.object({
    Ports: z.record(z.string(), z.array(z.object({ HostPort: z.coerce.number() })).nullable()),
  }),
});
const labels = z.record(z.string(), z.string()).nullable();
const labelled = z.array(z.object({ Labels: labels }));

const having = (wanted: Record<string, string>) =>
  encodeURIComponent(
    JSON.stringify({ label: Object.entries(wanted).map((pair) => pair.join("=")) }),
  );

const message = z.object({ message: z.string() });

/** Whoever runs the server needs the words of Docker, such as that its disk is full. */
const failure = ({ status, body }: { status: number; body: unknown }) =>
  Object.assign(new Error("Docker refused"), {
    code: `${status} ${message.safeParse(body).data?.message ?? ""}`,
  });

/** Requests to Docker over its socket. */
function requests(socketPath: string, signal: AbortSignal | undefined) {
  const send = (method: string, path: string, body?: object) =>
    new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      const headers = { "content-type": "application/json" };
      const away = (error: Error) => {
        reject(new DockerAway("Docker does not answer", { cause: error }));
      };
      const sent = httpRequest(
        { socketPath, method, path: VERSION + path, headers, timeout: SILENCE, signal },
        (response) => {
          const isJson = response.headers["content-type"]?.includes("json");
          (isJson ? json(response) : text(response)).then((content) => {
            resolve({ status: response.statusCode ?? 0, body: content });
          }, away);
        },
      );
      sent.on("error", away);
      sent.on("timeout", () => sent.destroy(new Error("Docker said nothing for a minute")));
      sent.end(body ? JSON.stringify(body) : undefined);
    });

  /** Returns the status and the body. Any status but a success and the `expected` ones throws. */
  return async (method: string, path: string, expected: Array<number>, body?: object) => {
    const answer = await send(method, path, body);
    if (answer.status >= 400 && !expected.includes(answer.status)) {
      throw failure(answer);
    }
    return answer;
  };
}

/** Speaks to Docker over its socket. Whoever has this socket is root on the server. */
export function dockerClient(socketPath: string, signal?: AbortSignal): Docker {
  const ask = requests(socketPath, signal);
  const remove = async (path: string) => {
    await ask("DELETE", path, [404]);
  };

  /** Also while it runs. Its volume and its network can go only once it is gone. */
  const removeContainer = async (name: string) => {
    const { status, body } = await ask("DELETE", `/containers/${name}?force=true`, [404, 409]);
    if (status !== 409) {
      return;
    }
    if (!message.safeParse(body).data?.message.includes("already in progress")) {
      throw failure({ status, body });
    }
    // Another worker is at it.
    await ask("POST", `/containers/${name}/wait?condition=removed`, [404]);
  };

  return {
    until: (end) => dockerClient(socketPath, end),
    imageId: async (name) => {
      const { status, body } = await ask("GET", `/images/${encodeURIComponent(name)}/json`, [404]);
      return status === 404 ? null : z.object({ Id: z.string() }).parse(body).Id;
    },
    volumeLabels: async (name) => {
      const { status, body } = await ask("GET", "/volumes/" + name, [404]);
      return status === 404 ? null : (z.object({ Labels: labels }).parse(body).Labels ?? {});
    },
    createVolume: async (name, wanted) => {
      await ask("POST", "/volumes/create", [], { Name: name, Labels: wanted });
    },
    createNetwork: async (name, wanted, subnet) => {
      const isThere = (await ask("GET", "/networks/" + name, [404])).status !== 404;
      if (isThere) {
        return true;
      }
      const { status, body } = await ask("POST", "/networks/create", [400, 403, 409], {
        Name: name,
        Labels: wanted,
        IPAM: { Config: [{ Subnet: subnet }] },
      });
      // Older versions answer 403 for addresses in use, and newer ones 400.
      const { data } = message.safeParse(body);
      if ((status === 400 || status === 403) && !data?.message.includes("overlap")) {
        throw failure({ status, body });
      }
      return status < 400 || status === 409;
    },
    findContainer: async (name) => {
      const { status, body } = await ask("GET", `/containers/${name}/json`, [404]);
      if (status === 404) {
        return null;
      }
      const { Config, State, NetworkSettings } = container.parse(body);
      return {
        isRunning: State.Running,
        fingerprint: Config.Labels[FINGERPRINT] ?? "",
        port: NetworkSettings.Ports[CONTROL_PORT + "/tcp"]?.[0]?.HostPort ?? null,
      };
    },
    createContainer: async (name, fingerprint, options) => {
      const own = "Labels" in options && typeof options.Labels === "object" ? options.Labels : {};
      const body = { ...options, Labels: { ...own, [FINGERPRINT]: fingerprint } };
      await ask("POST", "/containers/create?name=" + name, [409], body);
    },
    start: async (name) => {
      await ask("POST", `/containers/${name}/start`, []);
    },
    // Without force, Docker refuses with 409 while it runs.
    removeStopped: async (name) => {
      await ask("DELETE", "/containers/" + name, [404, 409]);
    },
    running: async (wanted, label) => {
      const { body } = await ask("GET", "/containers/json?filters=" + having(wanted), []);
      return labelled.parse(body).flatMap(({ Labels }) => Labels?.[label] ?? []);
    },
    labelled: async (wanted, label) => {
      const filters = having(wanted);
      const found = [
        labelled.parse((await ask("GET", "/containers/json?all=true&filters=" + filters, [])).body),
        z
          .object({ Volumes: labelled.nullable() })
          .parse((await ask("GET", "/volumes?filters=" + filters, [])).body).Volumes ?? [],
        labelled.parse((await ask("GET", "/networks?filters=" + filters, [])).body),
      ].flat();
      return [...new Set(found.flatMap(({ Labels }) => Labels?.[label] ?? []))];
    },
    removeAll: async (name) => {
      await removeContainer(name);
      await remove("/volumes/" + name);
      await remove("/networks/" + name);
    },
  };
}

interface Container {
  isRunning: boolean;
  fingerprint: string;
  /** The published port. Null while it does not run. */
  port: number | null;
}

/** What Runhall asks of Docker. Only a worker has it. Every call throws `DockerAway` without an answer. */
export interface Docker {
  /** The same Docker, which gives up when the signal aborts. */
  until: (signal: AbortSignal) => Docker;
  /** The ID behind the name of an image. Null when there is none. */
  imageId: (name: string) => Promise<string | null>;
  /** Null when there is none, and empty for one that Docker made by itself. */
  volumeLabels: (name: string) => Promise<Record<string, string> | null>;
  /** Changes nothing when it exists. */
  createVolume: (name: string, labels: Record<string, string>) => Promise<void>;
  /** Returns false when another network has these addresses. Changes nothing when it exists. */
  createNetwork: (name: string, labels: Record<string, string>, subnet: string) => Promise<boolean>;
  findContainer: (name: string) => Promise<Container | null>;
  /** Changes nothing when it exists, because another worker was faster. */
  createContainer: (name: string, fingerprint: string, options: object) => Promise<void>;
  /** Changes nothing when it runs. */
  start: (name: string) => Promise<void>;
  /** Only one that is stopped. */
  removeStopped: (name: string) => Promise<void>;
  /** The values of a label on the containers with these labels that run. */
  running: (labels: Record<string, string>, wanted: string) => Promise<Array<string>>;
  /** The values of a label on everything with these labels, whether it runs or not. */
  labelled: (labels: Record<string, string>, wanted: string) => Promise<Array<string>>;
  /** Removes the container, also while it runs, its volume and its network. */
  removeAll: (name: string) => Promise<void>;
}

export class DockerAway extends Error {
  override readonly name = "DockerAway";
}
