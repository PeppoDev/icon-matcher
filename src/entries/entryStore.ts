import Gio from "gi://Gio";
import GLib from "gi://GLib";

import {
  DESKTOP_SUFFIX,
  EXTRACTED_DIR_NAME,
  ICON_SUFFIX,
  MATCHED_DIR,
} from "../constants.js";
import {
  deleteFile,
  ensureDir,
  fileExists,
  listChildren,
  loadKeyFile,
  readBytes,
  saveKeyFile,
  updateDesktopDatabase,
  writeBytes,
} from "../core/io.js";
import { logger } from "../core/logger.js";
import type { Nullable } from "../types.js";
import { getString, removeKey } from "../utils/keyFile.js";
import {
  DESKTOP_GROUP,
  headerComment,
  MetaKey,
  parseLegacyHeader,
  type EntryMetadata,
} from "../utils/metadata.js";
import { generatedFileName } from "../utils/naming.js";

const STRIPPED_KEYS = ["MimeType", "DBusActivatable"];
const STARTUP_WM_CLASS_KEY = "StartupWMClass";
const NO_DISPLAY_KEY = "NoDisplay";
const ICON_KEY = "Icon";
const NAME_KEY = "Name";

type SyncOutcome = "synced" | "skipped" | "deleted";

export type SyncReport = Record<SyncOutcome | "failed", number>;

export class EntryStore {
  readonly #dir: Gio.File;
  readonly #extractedDir: Gio.File;

  constructor(dirPath: string = MATCHED_DIR) {
    this.#dir = Gio.File.new_for_path(dirPath);
    this.#extractedDir = this.#dir.get_child(EXTRACTED_DIR_NAME);
  }

  fileFor(wmClass: string): Gio.File {
    return this.#dir.get_child(
      `${generatedFileName(wmClass)}${DESKTOP_SUFFIX}`,
    );
  }

  isSynthetic(kind: Nullable<string>) {
    return kind === "synthetic";
  }

  iconFor(wmClass: string): Gio.File {
    return this.#extractedDir.get_child(
      `${generatedFileName(wmClass)}${ICON_SUFFIX}`,
    );
  }

  async list(): Promise<Gio.File[]> {
    const children = await listChildren(this.#dir);
    return children.filter((file) =>
      file.get_basename()?.endsWith(DESKTOP_SUFFIX),
    );
  }

  async save(target: Gio.File, keyFile: GLib.KeyFile, meta: EntryMetadata) {
    keyFile.set_string(DESKTOP_GROUP, STARTUP_WM_CLASS_KEY, meta.wmClass);
    keyFile.set_boolean(DESKTOP_GROUP, NO_DISPLAY_KEY, true);
    for (const key of STRIPPED_KEYS) removeKey(keyFile, key);
    keyFile.set_string(DESKTOP_GROUP, MetaKey.kind, meta.kind);
    keyFile.set_string(DESKTOP_GROUP, MetaKey.source, meta.source);
    keyFile.set_string(DESKTOP_GROUP, MetaKey.wmClass, meta.wmClass);
    keyFile.set_string(DESKTOP_GROUP, MetaKey.matchType, meta.matchType);
    keyFile.set_integer(DESKTOP_GROUP, MetaKey.score, meta.score);
    keyFile.set_comment(null, null, headerComment(meta));

    await ensureDir(this.#dir);
    await saveKeyFile(target, keyFile);
  }

  async saveIcon(target: Gio.File, png: Uint8Array) {
    await ensureDir(this.#extractedDir);
    await writeBytes(target, png);
  }

  async #readMetadata(file: Gio.File): Promise<Nullable<EntryMetadata>> {
    const bytes = await readBytes(file);
    const keyFile = new GLib.KeyFile();
    keyFile.load_from_bytes(bytes, GLib.KeyFileFlags.NONE);

    const legacy = parseLegacyHeader(new TextDecoder("utf-8").decode(bytes));
    const source = getString(keyFile, MetaKey.source) ?? legacy.source;
    // Because old version I need to check every corner for this little fucker
    const wmClass =
      getString(keyFile, MetaKey.wmClass) ??
      getString(keyFile, STARTUP_WM_CLASS_KEY) ??
      file.get_basename()?.replace(/\.desktop$/, "");
    if (!source || !wmClass) return null;

    const score = Number(
      getString(keyFile, MetaKey.score) ?? legacy.score ?? 0,
    );
    return {
      // Files without a kind are legacy ghosts
      kind: this.isSynthetic(getString(keyFile, MetaKey.kind))
        ? "synthetic"
        : "ghost",
      source,
      wmClass,
      matchType:
        getString(keyFile, MetaKey.matchType) ?? legacy.matchType ?? "unknown",
      score: Number.isFinite(score) ? score : 0,
    };
  }

  exists(file: Gio.File): Promise<boolean> {
    return fileExists(file);
  }

  async sync(): Promise<SyncReport> {
    const report: SyncReport = { synced: 0, skipped: 0, failed: 0, deleted: 0 };

    for (const file of await this.list()) {
      try {
        const meta = await this.#readMetadata(file);
        if (!meta) {
          logger.warn(`No metadata, skipping ${file.get_path()}`);
          report.skipped++;
          continue;
        }

        const outcome = this.isSynthetic(meta.kind)
          ? await this.#syncSynthetic(file, meta)
          : await this.#syncGhost(file, meta);
        report[outcome]++;
      } catch (err) {
        logger.error(`Failed syncing ${file.get_path()}`, err);
        report.failed++;
      }
    }

    const hasAnyChange = report.synced + report.deleted > 0;

    if (hasAnyChange) await updateDesktopDatabase();
    return report;
  }

  async #syncGhost(file: Gio.File, meta: EntryMetadata): Promise<SyncOutcome> {
    const sourcePath = await this.#resolveSource(meta.source);
    const sourceFile = Gio.File.new_for_path(sourcePath);
    if (!(await fileExists(sourceFile))) {
      logger.warn(`Source not available, removing ghost: ${file.get_path()}`);
      await deleteFile(file);
      return "deleted";
    }

    const source = await loadKeyFile(sourceFile);
    const ghost = await loadKeyFile(file);

    const hasChangedIcon =
      getString(source, ICON_KEY) !== getString(ghost, ICON_KEY);
    const hasChangedName =
      getString(source, NAME_KEY) !== getString(ghost, NAME_KEY);
    const isLegacy = getString(ghost, MetaKey.kind) === null;

    const hasChanged = hasChangedIcon || hasChangedName || isLegacy;
    if (!hasChanged) return "skipped";

    await this.save(file, source, { ...meta, source: sourcePath });
    logger.debug(`Synced ${file.get_path()}`);
    return "synced";
  }

  async #syncSynthetic(
    file: Gio.File,
    meta: EntryMetadata,
  ): Promise<SyncOutcome> {
    if (await fileExists(Gio.File.new_for_path(meta.source))) return "skipped";

    logger.warn(`Exe not available, removing entry: ${file.get_path()}`);
    const icon = this.iconFor(meta.wmClass);
    if (await fileExists(icon)) await deleteFile(icon);
    await deleteFile(file);
    return "deleted";
  }

  // First version could generate a ghost file recursion for that reason it tracks the chain back
  async #resolveSource(source: string): Promise<string> {
    const seen = new Set<string>();
    let current = source;

    while (this.#isInside(current) && !seen.has(current)) {
      seen.add(current);
      const file = Gio.File.new_for_path(current);
      if (!(await fileExists(file))) break;

      const meta = await this.#readMetadata(file);
      if (!meta) break;
      current = meta.source;
    }

    return current;
  }

  #isInside(path: string): boolean {
    return path.startsWith(`${this.#dir.get_path()}/`);
  }

  async reset(): Promise<number> {
    let deleted = 0;

    // Icons first, a folder can only be deleted when it is empty
    const files = [
      ...(await listChildren(this.#extractedDir)),
      ...(await listChildren(this.#dir)),
    ];

    for (const file of files) {
      try {
        await deleteFile(file);
        deleted++;
      } catch (err) {
        logger.error(`Failed deleting ${file.get_path()}`, err);
      }
    }

    if (deleted > 0) await updateDesktopDatabase();
    return deleted;
  }
}
