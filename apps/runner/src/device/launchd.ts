import type { Host } from "../system/host.ts";
import { logIn, programIn } from "./folder.ts";

const xml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** `KeepAlive` starts it again after anything but a clean end, which means that it is not wanted. */
export const plist = (
  { node, path }: Host,
  name: string,
  folder: string,
) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${xml(name)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(node)}</string>
    <string>${xml(programIn(folder))}</string>
    <string>run</string>
    <string>${xml(folder)}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>${xml(path)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key>
  <dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${xml(logIn(folder))}</string>
  <key>StandardErrorPath</key><string>${xml(logIn(folder))}</string>
</dict>
</plist>
`;
