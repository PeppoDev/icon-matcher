import Gio from "gi://Gio";
import GLib from "gi://GLib";

import type { Nullable } from "../types.js";
import { decodeIconDib } from "./dib.js";
import { extractIcon } from "./peIcon.js";
import { encodePng } from "./png.js";

// Entry point of src/exe. The I/O helpers live here, and not in core/io.ts, to
// keep this folder isolated while the extraction is experimental.

Gio._promisify(Gio.File.prototype, "read_async");
Gio._promisify(Gio.InputStream.prototype, "read_bytes_async");
Gio._promisify(Gio.InputStream.prototype, "close_async");

// Reads only the requested range, never the whole executable
async function readRange(
  stream: Gio.FileInputStream,
  offset: number,
  length: number,
): Promise<Uint8Array> {
  stream.seek(offset, GLib.SeekType.SET, null);
  const out = new Uint8Array(length);
  let filled = 0;
  while (filled < length) {
    const chunk = await stream.read_bytes_async(
      length - filled,
      GLib.PRIORITY_DEFAULT,
      null,
    );
    const bytes = chunk.toArray();
    if (bytes.length === 0) break;
    out.set(bytes, filled);
    filled += bytes.length;
  }
  return out.subarray(0, filled);
}

function zlibCompress(data: Uint8Array): Uint8Array {
  const memory = Gio.MemoryOutputStream.new_resizable();
  const stream = new Gio.ConverterOutputStream({
    baseStream: memory,
    converter: new Gio.ZlibCompressor({
      format: Gio.ZlibCompressorFormat.ZLIB,
      level: -1,
    }),
  });
  stream.write_all(data, null);
  stream.close(null);
  return memory.steal_as_bytes().toArray();
}

// Biggest icon of the executable as PNG bytes, null if it has none
export async function extractPng(exe: Gio.File): Promise<Nullable<Uint8Array>> {
  const stream = await exe.read_async(GLib.PRIORITY_DEFAULT, null);
  try {
    const icon = await extractIcon((offset, length) =>
      readRange(stream, offset, length),
    );
    if (!icon) return null;
    if (icon.kind === "png") return icon.bytes;

    const image = decodeIconDib(icon.bytes);
    return image ? encodePng(image, zlibCompress) : null;
  } finally {
    await stream.close_async(GLib.PRIORITY_DEFAULT, null);
  }
}
