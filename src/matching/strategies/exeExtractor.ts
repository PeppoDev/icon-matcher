import Gio from "gi://Gio";
import { fileExists, readText } from "../../core/io.js";
import { logger } from "../../core/logger.js";
import type { ExtensionSettings } from "../../core/settings.js";
import type {
  MappedWindow,
  MatchStrategy,
  Nullable,
  SyntheticMatchResult,
} from "../../types.js";

// TODO: add flatpak support
const PROC_PATH = "/proc/:pid/maps";

export class ExeExtractor implements MatchStrategy {
  readonly name = "exeExtractor" as const;

  constructor(private readonly settings: ExtensionSettings) {}

  async match(win: MappedWindow): Promise<Nullable<SyntheticMatchResult>> {
    if (!this.settings.isExeExtractorEnabled) {
      logger.debug("Exe extractor is disabled, ending early.");
      return null;
    }

    logger.debug(`Trying to fix window with pid=${win.pid} by exe extractor.`);

    const file = await this._resolveFile(win.pid);
    if (!file) return null;

    logger.debug(`Exe found on ${file.get_path()}.`);

    const result: SyntheticMatchResult = {
      exe: file,
      title: win.title,
      kind: "synthetic",
      matchType: "exeExtractor",
      reason: "exe extraction",
      score: 0,
    };

    return result;
  }

  // TODO: I am getting the first exe but sometimes it could not be the right one
  // Hunt showdown looks like an example
  async _resolveFile(pid: string): Promise<Nullable<Gio.File>> {
    const path = PROC_PATH.replace(":pid", pid);
    const mapsFile = Gio.File.new_for_path(path);

    const existsMap = await fileExists(mapsFile);
    if (!existsMap) {
      logger.debug(`Map file for pid=${pid} not found.`);
      return null;
    }

    let mapContent: string;
    try {
      mapContent = await readText(mapsFile);
    } catch (err) {
      logger.debug(`Could not read ${path}`, err);
      return null;
    }

    const result = this._findFirstExe(mapContent);

    if (!result) {
      logger.debug("No line with exe found.");
      return null;
    }

    const exeFile = Gio.File.new_for_path(result);
    const existsExeFile = await fileExists(exeFile);

    if (!existsExeFile) return null;

    return exeFile;
  }

  _findFirstExe(content: string): Nullable<string> {
    // TODO improve this shit
    return (
      content
        .split(/\r?\n/)
        .find((line) => line.toLowerCase().endsWith(".exe"))
        ?.split(/\s+/)
        .slice(5)
        .join(" ") ?? null
    );
  }
}
