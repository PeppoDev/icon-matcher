import Gio from "gi://Gio";
import GLib from "gi://GLib";

import { updateDesktopDatabase } from "../core/io.js";
import { logger } from "../core/logger.js";
import { extractPng } from "../exe/extractPng.js";
import type { Nullable, SyntheticFixRequest, Writer } from "../types.js";
import { DESKTOP_GROUP } from "../utils/metadata.js";
import type { EntryStore } from "./entryStore.js";

export class SyntheticWriter implements Writer<SyntheticFixRequest> {
  constructor(private readonly store: EntryStore) {}

  async apply({
    wmClass,
    match,
  }: SyntheticFixRequest): Promise<Nullable<Gio.File>> {
    const exe = match.exe;
    const exePath = exe?.get_path();
    if (!exe || !exePath) return null;

    const target = this.store.fileFor(wmClass);
    if (await this.store.exists(target)) {
      logger.debug(`Fix already on disk: ${target.get_path()}`);
      return target;
    }

    const icon = await this.extractExe(wmClass, exe);
    const iconPath = icon?.get_path();
    if (!icon || !iconPath) return null;

    // TODO: use the ProductName inside the exe
    const name = match.title.trim() || wmClass;

    // TODO: create a map for this
    await this.store.save(target, this.#createKeyFile(name, iconPath), {
      kind: "synthetic",
      source: exePath,
      wmClass,
      matchType: match.matchType,
      score: match.score,
    });
    await updateDesktopDatabase();
    logger.debug(`Wrote synthetic entry: ${target.get_path()}`);
    return target;
  }

  #createKeyFile(name: string, iconPath: string): GLib.KeyFile {
    const keyFile = new GLib.KeyFile();
    keyFile.set_string(DESKTOP_GROUP, "Type", "Application");
    keyFile.set_string(DESKTOP_GROUP, "Name", name);
    // TODO: maybe in the future support a true exec, for steam is relatively safe
    keyFile.set_string(DESKTOP_GROUP, "Exec", "true");
    keyFile.set_string(DESKTOP_GROUP, "Icon", iconPath);
    return keyFile;
  }

  async extractExe(
    wmClass: string,
    exe: Gio.File,
  ): Promise<Nullable<Gio.File>> {
    const png = await extractPng(exe);
    if (!png) {
      logger.debug(`No icon inside ${exe.get_path()}`);
      return null;
    }

    const target = this.store.iconFor(wmClass);
    await this.store.saveIcon(target, png);
    logger.debug(`Saved exe icon: ${target.get_path()}`);
    return target;
  }
}
