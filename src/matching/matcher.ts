import { ExtensionSettings } from "../core/settings.js";
import type {
  AnyMatchResult,
  AppCatalog,
  MappedWindow,
  MatchStrategy,
  Nullable,
} from "../types.js";
import { DeterministicStrategy } from "./strategies/deterministic.js";
import { ExeExtractor } from "./strategies/exeExtractor.js";
import { HeuristicStrategy } from "./strategies/heuristic.js";

export class Matcher {
  #strategies: MatchStrategy[] = [];

  constructor(settings: ExtensionSettings) {
    this.#strategies = [
      new DeterministicStrategy(),
      new HeuristicStrategy(),
      new ExeExtractor(settings),
    ];
  }

  async match(
    win: MappedWindow,
    catalog: AppCatalog,
  ): Promise<Nullable<AnyMatchResult>> {
    for (const strategy of this.#strategies) {
      const result = await strategy.match(win, catalog);
      if (result) return result;
    }
    return null;
  }
}
