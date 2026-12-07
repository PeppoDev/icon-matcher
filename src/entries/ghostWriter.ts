import Gio from "gi://Gio";

import { loadKeyFile, updateDesktopDatabase } from "../core/io.js";
import { logger } from "../core/logger.js";
import type { GhostFixRequest, Nullable, Writer } from "../types.js";
import type { EntryStore } from "./entryStore.js";

export class GhostWriter implements Writer<GhostFixRequest> {
  constructor(private readonly store: EntryStore) {}

  async apply({
    wmClass,
    appInfo,
    match,
  }: GhostFixRequest): Promise<Nullable<Gio.File>> {
    const id = appInfo.get_id();

    if (appInfo.get_startup_wm_class() === wmClass) {
      logger.debug(`${id} already has StartupWMClass=${wmClass}`);
      return null;
    }

    if (!appInfo.get_icon()) return null;

    const source = appInfo.get_filename();
    if (!source) {
      logger.debug(`${id} has no file on disk, skipping`);
      return null;
    }

    const target = this.store.fileFor(wmClass);
    if (await this.store.exists(target)) {
      logger.debug(`Fix already on disk: ${target.get_path()}`);
      return target;
    }

    const keyFile = await loadKeyFile(Gio.File.new_for_path(source));
    await this.store.save(target, keyFile, {
      kind: "ghost",
      source,
      wmClass,
      matchType: match.matchType,
      score: match.score,
    });
    await updateDesktopDatabase();
    logger.debug(`Wrote fix: ${target.get_path()}`);
    return target;
  }
}
