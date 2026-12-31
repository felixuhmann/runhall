const VERSION = "RFB 003.008\n";
const MAX_CLIPBOARD = 256 * 1024;

type Input = "key" | "pointer" | "clipboard" | "resize";

/** Length and kind of the message at the start, or null while its length is still unknown. */
function measure(data: Buffer): { length: number; input: Input | null } | null {
  const lengthAt = (needed: number, read: () => { length: number; input: Input | null }) =>
    data.length < needed ? null : read();
  switch (data[0]) {
    case 0:
      return { length: 20, input: null };
    case 2:
      return lengthAt(4, () => ({ length: 4 + 4 * data.readUInt16BE(2), input: null }));
    case 3:
      return { length: 10, input: null };
    case 4:
      return { length: 8, input: "key" };
    case 5:
      // The first bit announces a byte with more buttons.
      return lengthAt(2, () => ({ length: data.readUInt8(1) & 0x80 ? 7 : 6, input: "pointer" }));
    case 6:
      return lengthAt(8, () => {
        const size = Math.abs(data.readInt32BE(4));
        if (size > MAX_CLIPBOARD) {
          throw new Error("The clipboard is too large");
        }
        return { length: 8 + size, input: "clipboard" };
      });
    case 150:
      return { length: 10, input: null };
    case 248:
      return lengthAt(9, () => ({ length: 9 + data.readUInt8(8), input: null }));
    case 251:
      return lengthAt(8, () => ({ length: 8 + 16 * data.readUInt8(6), input: "resize" }));
    case 255:
      return { length: 12, input: "key" };
    default:
      throw new Error("Unknown VNC message " + data.readUInt8(0));
  }
}

/**
 * Takes what a viewer sends and returns what may reach the screen. Keys, mouse and clipboard pass only
 * while `isDriving` says so, and nobody changes the size of the screen, because the coordinates of the
 * agent would change with it. Throws when it cannot tell where a message ends.
 */
export function filterInput(isDriving: () => boolean, onInput: () => void) {
  let rest = Buffer.alloc(0);
  /** Lengths of the version, the kind of protection and the wish to share the screen. */
  const greeting = [VERSION.length, 1, 1];

  const next = () => {
    const [length] = greeting;
    if (length !== undefined) {
      if (rest.length < length) {
        return null;
      }
      if (length === VERSION.length && rest.toString("latin1", 0, length) !== VERSION) {
        throw new Error("Only VNC version 3.8 is supported");
      }
      greeting.shift();
      return { length, input: null };
    }
    const message = rest.length > 0 ? measure(rest) : null;
    return message && rest.length >= message.length ? message : null;
  };

  return (data: Buffer) => {
    rest = Buffer.concat([rest, data]);
    const passed: Array<Buffer> = [];
    for (let message = next(); message; message = next()) {
      const bytes = rest.subarray(0, message.length);
      rest = rest.subarray(message.length);
      if (message.input === null || (message.input !== "resize" && isDriving())) {
        passed.push(bytes);
      }
      if (isDriving() && (message.input === "key" || (message.input === "pointer" && bytes[1]))) {
        onInput();
      }
    }
    return Buffer.concat(passed);
  };
}
