import type { Nullable } from "../types.js";

// Reads the icon embedded in a Windows executable (PE resources). The file is
// untrusted, so every read is bounds checked and every count is capped. Only
// the headers and the needed resource entries are read, never the whole file.

export type ReadAt = (offset: number, length: number) => Promise<Uint8Array>;

export type IconImage =
  { kind: "png"; bytes: Uint8Array } | { kind: "dib"; bytes: Uint8Array };

const RT_ICON = 3;
const RT_GROUP_ICON = 14;

const MAX_HEADER_OFFSET = 1024 * 1024;
const MAX_SECTIONS = 96;
const MAX_DIR_ENTRIES = 1024;
const MAX_GROUP_ENTRIES = 64;
export const MAX_ICON_BYTES = 4 * 1024 * 1024;

const PE32_MAGIC = 0x10b;
const PE32_PLUS_MAGIC = 0x20b;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

class PeFormatError extends Error {}

interface Section {
  virtualAddress: number;
  virtualSize: number;
  rawSize: number;
  rawOffset: number;
}

interface DirEntry {
  id: Nullable<number>;
  isDir: boolean;
  offset: number;
}

interface GroupEntry {
  width: number;
  bitCount: number;
  bytes: number;
  id: number;
}

function u16(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 2 > bytes.length) throw new PeFormatError("u16");
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) throw new PeFormatError("u32");
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

export function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((value, i) => bytes[i] === value);
}

class PeFile {
  #sections: Section[] = [];
  #resourceRoot = 0;

  constructor(private readonly read: ReadAt) {}

  async #readExact(offset: number, length: number): Promise<Uint8Array> {
    if (!Number.isSafeInteger(offset) || offset < 0 || length < 0)
      throw new PeFormatError("bad range");
    const bytes = await this.read(offset, length);
    if (bytes.length < length) throw new PeFormatError("truncated");
    return bytes;
  }

  // Returns false when the file is a valid PE without resources
  async load(): Promise<boolean> {
    const dos = await this.#readExact(0, 64);
    if (dos[0] !== 0x4d || dos[1] !== 0x5a) throw new PeFormatError("no MZ");

    const peOffset = u32(dos, 0x3c);
    if (peOffset > MAX_HEADER_OFFSET) throw new PeFormatError("bad e_lfanew");

    const coff = await this.#readExact(peOffset, 24);
    if (u32(coff, 0) !== 0x00004550) throw new PeFormatError("no PE");

    const sectionCount = u16(coff, 6);
    const optionalSize = u16(coff, 20);
    if (sectionCount === 0 || sectionCount > MAX_SECTIONS)
      throw new PeFormatError("bad section count");

    const optional = await this.#readExact(peOffset + 24, optionalSize);
    const magic = u16(optional, 0);
    const dataDirs =
      magic === PE32_MAGIC ? 96 : magic === PE32_PLUS_MAGIC ? 112 : -1;
    if (dataDirs < 0) throw new PeFormatError("bad optional magic");

    // Resources are the third data directory
    if (u32(optional, dataDirs - 4) < 3) return false;
    const resourceRva = u32(optional, dataDirs + 16);
    if (resourceRva === 0) return false;

    const table = await this.#readExact(
      peOffset + 24 + optionalSize,
      sectionCount * 40,
    );
    for (let i = 0; i < sectionCount; i++) {
      const base = i * 40;
      this.#sections.push({
        virtualSize: u32(table, base + 8),
        virtualAddress: u32(table, base + 12),
        rawSize: u32(table, base + 16),
        rawOffset: u32(table, base + 20),
      });
    }

    this.#resourceRoot = this.#rvaToOffset(resourceRva);
    return true;
  }

  #rvaToOffset(rva: number): number {
    for (const s of this.#sections) {
      const span = Math.max(s.virtualSize, s.rawSize);
      if (rva >= s.virtualAddress && rva < s.virtualAddress + span) {
        const delta = rva - s.virtualAddress;
        if (delta >= s.rawSize) break;
        return s.rawOffset + delta;
      }
    }
    throw new PeFormatError("rva outside sections");
  }

  async #readDir(relative: number): Promise<DirEntry[]> {
    const offset = this.#resourceRoot + relative;
    const header = await this.#readExact(offset, 16);
    const count = u16(header, 12) + u16(header, 14);
    if (count > MAX_DIR_ENTRIES) throw new PeFormatError("too many entries");
    if (count === 0) return [];

    const raw = await this.#readExact(offset + 16, count * 8);
    const entries: DirEntry[] = [];
    for (let i = 0; i < count; i++) {
      const name = u32(raw, i * 8);
      const target = u32(raw, i * 8 + 4);
      entries.push({
        // Named entries (high bit) are not referenced by id
        id: name & 0x80000000 ? null : name,
        isDir: (target & 0x80000000) !== 0,
        offset: target & 0x7fffffff,
      });
    }
    return entries;
  }

  // Type -> name/id -> language -> data. The tree has a fixed depth of three,
  // and each level must have the expected kind, so it cannot loop.
  async #resource(
    type: number,
    id: Nullable<number>,
  ): Promise<Nullable<Uint8Array>> {
    const types = await this.#readDir(0);
    const typeEntry = types.find((e) => e.id === type && e.isDir);
    if (!typeEntry) return null;

    const names = (await this.#readDir(typeEntry.offset)).filter(
      (e) => e.isDir,
    );
    const nameEntry = id === null ? names[0] : names.find((e) => e.id === id);
    if (!nameEntry) return null;

    const langs = (await this.#readDir(nameEntry.offset)).filter(
      (e) => !e.isDir,
    );
    if (langs.length === 0) return null;

    const data = await this.#readExact(
      this.#resourceRoot + langs[0].offset,
      16,
    );
    const size = u32(data, 4);
    if (size === 0 || size > MAX_ICON_BYTES) return null;
    return this.#readExact(this.#rvaToOffset(u32(data, 0)), size);
  }

  async #groupEntries(): Promise<GroupEntry[]> {
    const group = await this.#resource(RT_GROUP_ICON, null);
    if (!group) return [];

    const count = Math.min(u16(group, 4), MAX_GROUP_ENTRIES);
    const entries: GroupEntry[] = [];
    for (let i = 0; i < count; i++) {
      const base = 6 + i * 14;
      if (base + 14 > group.length) break;
      entries.push({
        width: group[base] || 256,
        bitCount: u16(group, base + 6),
        bytes: u32(group, base + 8),
        id: u16(group, base + 12),
      });
    }
    // Biggest first, then the deepest color
    return entries
      .filter((e) => e.bytes > 0 && e.bytes <= MAX_ICON_BYTES)
      .sort((a, b) => b.width - a.width || b.bitCount - a.bitCount);
  }

  async icon(): Promise<Nullable<IconImage>> {
    for (const entry of await this.#groupEntries()) {
      const bytes = await this.#resource(RT_ICON, entry.id);
      if (!bytes) continue;
      return isPng(bytes) ? { kind: "png", bytes } : { kind: "dib", bytes };
    }
    return null;
  }
}

// Null when the file is not a PE, is malformed or has no icon.
// I/O errors from `read` are not swallowed.
export async function extractIcon(read: ReadAt): Promise<Nullable<IconImage>> {
  const pe = new PeFile(read);
  try {
    if (!(await pe.load())) return null;
    return await pe.icon();
  } catch (err) {
    if (err instanceof PeFormatError) return null;
    throw err;
  }
}
