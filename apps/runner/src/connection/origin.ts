import { BlockList, isIP } from "node:net";

const nearby = new BlockList();
for (const [network, prefix] of [
  ["127.0.0.0", 8],
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["169.254.0.0", 16],
] as const) {
  nearby.addSubnet(network, prefix);
}
nearby.addAddress("::1", "ipv6");
nearby.addSubnet("fc00::", 7, "ipv6");
nearby.addSubnet("fe80::", 10, "ipv6");

/** The key goes there, so anything but a private network needs HTTPS. */
export function readOrigin(address: string): string {
  const url = URL.canParse(address) ? new URL(address) : null;
  const host = url?.hostname.replaceAll(/[[\]]/gu, "") ?? "";
  const version = isIP(host);
  const isNearby =
    host === "localhost" ||
    host.endsWith(".local") ||
    (version > 0 && nearby.check(host, version === 6 ? "ipv6" : "ipv4"));
  if (url?.protocol !== "https:" && !(url?.protocol === "http:" && isNearby)) {
    throw new Error("Use the command from Your devices. Its address starts with https://");
  }
  return url.origin;
}
