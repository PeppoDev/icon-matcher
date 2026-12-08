import type Gio from "gi://Gio";
import Meta from "gi://Meta";
import Shell from "gi://Shell";

import { FALLBACK_ICON } from "../constants.js";
import { toMappedWindow } from "../mappers/window.js";
import type { Matcher } from "../matching/matcher.js";
import type {
  AnyMatchResult,
  FixerOutcome,
  GhostFixRequest,
  GhostMatchResult,
  Nullable,
  SyntheticFixRequest,
  SyntheticMatchResult,
  Writer,
} from "../types.js";
import { hasControlChars } from "../utils/normalize.js";
import { AppIndexer } from "./appIndexer.js";
import { blackList } from "./blacklist.js";
import { fileExists } from "./io.js";
import { logger } from "./logger.js";

export class Fixer {
  #fixed = new Map<string, Nullable<Gio.File>>();
  #indexer: AppIndexer;

  // Guardrails for async operations
  #disposed = false;

  constructor(
    private readonly matcher: Matcher,
    private readonly ghostWriter: Writer<GhostFixRequest>,
    private readonly syntheticWriter: Writer<SyntheticFixRequest>,
  ) {
    this.#indexer = new AppIndexer(() => this.#onAppsChanged());
  }

  apply(win: Meta.Window, isRetry: boolean): Promise<FixerOutcome> {
    return this.#inspect(win, isRetry);
  }

  async #inspect(win: Meta.Window, isRetry: boolean): Promise<FixerOutcome> {
    const window = toMappedWindow(win);
    const { wmClass, title } = window;
    logger.debug(
      `Inspecting window "${title}" (${wmClass})${isRetry ? " after title change" : ""}`,
    );

    if (!wmClass) return "wait-wm-class";

    if (hasControlChars(wmClass)) {
      logger.debug(
        `wm class ${JSON.stringify(wmClass)} has control characters, skipping`,
      );
      return "done";
    }

    if (this.#fixed.has(wmClass)) return "done";

    if (blackList.isBlackListed(wmClass)) {
      logger.debug(`wm class ${wmClass} is blacklisted, skipping`);
      return "done";
    }

    const currentApp = Shell.WindowTracker.get_default().get_window_app(win);
    if (!currentApp || !this.#needsFix(currentApp)) {
      logger.debug("Window already has an app with an icon");
      return "done";
    }

    const result = await this.matcher.match(window, this.#indexer);

    if (!result) {
      logger.debug("-> No candidate found, cannot fix automatically");
      return "done";
    }

    const candidate = result.kind === "ghost" ? result.app.id : wmClass;
    logger.debug(
      `\t✔ Best candidate: ${candidate} (${result.matchType}, score=${result.score}, ` +
        `rule="${result.reason}") — applying fix`,
    );

    this.#fixed.set(wmClass, null);
    this.#apply(wmClass, result).catch((err) => {
      this.#fixed.delete(wmClass);
      logger.error(`Failed to apply fix for ${wmClass}`, err);
    });
    return "done";
  }

  async #apply(wmClass: string, result: AnyMatchResult) {
    let file: Nullable<Gio.File>;
    if (result.kind === "synthetic") {
      file = await this.#applySynthetic(wmClass, result);
    } else {
      file = await this.#applyGhost(wmClass, result);
    }

    if (!this.#disposed && this.#fixed.has(wmClass))
      this.#fixed.set(wmClass, file);
  }

  async #applySynthetic(
    wmClass: string,
    match: SyntheticMatchResult,
  ): Promise<Nullable<Gio.File>> {
    return await this.syntheticWriter.apply({ wmClass, match });
  }

  async #applyGhost(
    wmClass: string,
    match: GhostMatchResult,
  ): Promise<Nullable<Gio.File>> {
    const appInfo = this.#indexer.desktopAppInfo(match.app.id);
    if (!appInfo) {
      logger.debug(`${match.app.id} has no desktop entry, skipping`);
      return null;
    }

    return this.ghostWriter.apply({ wmClass, appInfo, match });
  }

  #needsFix(app: Shell.App): boolean {
    if (app.is_window_backed()) return true;

    const isSynthetic =
      app.get_app_info()?.get_string("X-IconMatcher-Kind") === "synthetic";
    if (isSynthetic) return true;

    const icon = app.get_icon()?.to_string();
    return !icon || icon === FALLBACK_ICON;
  }

  async #onAppsChanged() {
    for (const [wmClass, file] of [...this.#fixed]) {
      if (!file || (await fileExists(file))) continue;
      if (this.#disposed) return;

      logger.debug(`Fix for ${wmClass} was removed, it will be redone`);
      this.#fixed.delete(wmClass);
    }
  }

  reset() {
    this.#disposed = true;
    this.#indexer.dispose();
    this.#fixed.clear();
  }
}
