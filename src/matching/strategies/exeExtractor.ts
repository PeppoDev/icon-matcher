import Gio from "gi://Gio";
import { fileExists, readText } from "../../core/io.js";
import { logger } from "../../core/logger.js";
import type {
  MappedWindow,
  MatchResult,
  MatchStrategy,
  Nullable,
} from "../../types.js";

// TODO: Flatpak, the exe path in maps may not exist outside the sandbox (try /proc/<pid>/root)
// and sync would delete the synthetic entry because of that
const PROC_PATH = "/proc/:pid/maps";

export class ExeExtractor implements MatchStrategy {
  readonly name = "exeExtractor" as const;

  match(win: MappedWindow): Nullable<MatchResult> {
    const file = this._resolveFile(win.pid);

    const result: MatchResult = {
      app: null,
      kind: "synthetic",
      matchType: "exeExtractor",
      reason: "exe extraction",
      score: 0,
    };

    return result;
  }

  // TODO: I am getting the first exe but sometimes it could not be the right one
  async _resolveFile(pid: string): Promise<Nullable<Gio.File>> {
    const path = PROC_PATH.replace(":pid", pid);
    const mapsFile = Gio.File.new_for_path(path);

    const existsMap = await fileExists(mapsFile);
    logger.debug("BUCETA, file existe");

    if (!existsMap) return null;
    const mapContent = await readText(mapsFile);

    const result = this._findFirstExe(mapContent);

    if (!result) return null;

    const exeFile = Gio.File.new_for_path(result);
    const existsExeFile = await fileExists(exeFile);

    if (!existsExeFile) return null;

    logger.debug("BUCETA, Linha com exe", result);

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
