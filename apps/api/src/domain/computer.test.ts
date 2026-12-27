import { expect, it } from "vite-plus/test";
import { computerKey, publicAddresses, subnetOf } from "./computer.ts";

it("gives each computer its own key, which another secret cannot make", () => {
  const key = computerKey("secret", "one");
  expect(key).toMatch(/^[a-f0-9]{64}$/u);
  expect(computerKey("secret", "one")).toBe(key);
  expect(computerKey("secret", "two")).not.toBe(key);
  expect(computerKey("other", "one")).not.toBe(key);
});

it("gives each computer a small network that starts at a multiple of eight", () => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [, third, fourth] = /^198\.18\.(\d+)\.(\d+)\/29$/u.exec(subnetOf("id", attempt)) ?? [];
    expect(Number(third)).toBeLessThan(256);
    expect(Number(fourth) % 8).toBe(0);
    expect(Number(fourth)).toBeLessThan(256);
  }
  expect(new Set([0, 1, 2, 3].map((attempt) => subnetOf("id", attempt))).size).toBe(4);
});

const at = (address: string) => ({ address, family: "IPv4" as const });

it("closes the public addresses of the server, and leaves out those that are closed anyway", () => {
  const interfaces = {
    eth0: [at("203.0.113.7"), at("192.168.1.20")],
    br0: [at("172.18.0.1"), at("198.18.3.9")],
    lo: [at("127.0.0.1"), { address: "2001:db8::7", family: "IPv6" as const }],
  };
  expect(publicAddresses(interfaces)).toEqual(["203.0.113.7"]);
});
