import type { Host } from "../system/host.ts";
import { programIn } from "./folder.ts";

const quoted = (text: string) =>
  '"' + text.replaceAll(/["\\]/gu, String.raw`\$&`).replaceAll("%", "%%") + '"';
const argument = (text: string) => quoted(text).replaceAll("$", "$$$$");

export const unit = ({ node, path }: Host, folder: string) => `[Unit]
Description=Runhall runner

[Service]
ExecStart=${[node, programIn(folder), "run", folder].map(argument).join(" ")}
Environment=${quoted("PATH=" + path)}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
`;
