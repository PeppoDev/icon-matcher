import type Gio from "gi://Gio";

import { NOTIFY_SETTINGS_CHANGED, SettingsKey } from "../constants.js";
import { Nullable } from "../types.js";
import { blackList } from "./blacklist.js";
import { logger } from "./logger.js";

export class ExtensionSettings {
  #isDebugEnabled = false;
  // TODO: change to false
  #isAutoSyncEnabled = true;
  #isExeExtractorEnabled = true;
  #settings: Nullable<Gio.Settings> = null;

  constructor(settings: Gio.Settings) {
    this.#init(settings);
    settings.connectObject(
      NOTIFY_SETTINGS_CHANGED,
      () => this.#init(settings),
      this,
    );
  }

  #init(settings: Gio.Settings) {
    this.#settings = settings;
    this.#isDebugEnabled = settings.get_boolean(SettingsKey.debug);
    this.#isAutoSyncEnabled = settings.get_boolean(SettingsKey.autoSync);
    this.#isExeExtractorEnabled = settings.get_boolean(SettingsKey.exeIcons);
    blackList.setPatterns(settings.get_strv(SettingsKey.blacklist));
    logger.setDebug(this.#isDebugEnabled);
    logger.debug("Settigns inited");
  }

  get isAutoSyncEnabled(): boolean {
    return this.#isAutoSyncEnabled;
  }

  get isDebugEnabled(): boolean {
    return this.#isDebugEnabled;
  }

  get isExeExtractorEnabled(): boolean {
    return this.#isExeExtractorEnabled;
  }

  reset() {
    this.#settings?.disconnectObject(this);
    blackList.setPatterns([]);
    logger.setDebug(false);
  }
}
