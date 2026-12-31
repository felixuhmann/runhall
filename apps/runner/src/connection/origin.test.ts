import { expect, it } from "vite-plus/test";
import { readOrigin } from "./origin.ts";

it("sends the key over HTTPS only, except to a computer nearby", () => {
  for (const address of [
    "https://runhall.example/some/page?x=1",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://studio.local",
    "http://192.168.1.20:8080",
    "http://10.1.2.3",
    "http://172.31.0.1",
    "http://[::1]:3000",
    "http://[fd00::1]",
  ]) {
    expect(readOrigin(address)).toBe(new URL(address).origin);
  }
  for (const address of [
    "http://runhall.example",
    "http://8.8.8.8",
    "http://172.32.0.1",
    "http://10.0.0.1.example.com",
    "http://localhost.example.com",
    "http://[2001:db8::1]",
    "ftp://localhost",
    "file:///etc/passwd",
    "runhall.example",
    "",
  ]) {
    expect(() => readOrigin(address)).toThrow("https://");
  }
});
