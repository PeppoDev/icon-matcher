import type Gio from "gi://Gio";
import type GioUnix from "gi://GioUnix";

export type Callback = (...args: any[]) => unknown;

export type FixerOutcome = "done" | "wait-wm-class" | "retry-on-title";

export interface MappedWindow {
  readonly wmClass: string;
  readonly appId: string;
  readonly title: string;
  readonly pid: string;
}

export interface HeuristicWindow {
  wm: string;
  appId: string;
  title: string;
  steamGameId: Nullable<string>;
}

export interface MappedApp {
  readonly id: string;
  readonly name: string;
  readonly commandline: string;
  readonly icon: string;
  // Phase 2: decides between editing the original in place or shadowing it
  readonly filename: string;
  readonly isGenerated: boolean;
  readonly hasIcon: boolean;
  readonly desktopId: string;
  readonly shortDesktopId: string;
  readonly nameLower: string;
  readonly desktopNormalized: string;
  readonly shortIdNormalized: string;
  readonly nameNormalized: string;
}

export interface AppCatalog {
  all(): readonly MappedApp[];
  lookup(desktopId: string): Nullable<MappedApp>;
}

export type EntryMatchType = "existing" | "synthetic";

export interface MatchResult {
  readonly app: Nullable<MappedApp>;
  readonly matchType: MatchType;
  readonly score: number;
  // TODO maybe delete this
  readonly runnerUpScore?: number;
  // TODO: and this
  readonly reason: string;
  readonly kind: EntryMatchType;
}

export type MatchType = "deterministic" | "heuristic" | "exeExtractor";

export interface MatchStrategy {
  readonly name: MatchType;
  match(win: MappedWindow, catalog: AppCatalog): Nullable<MatchResult>;
}

export interface FixRequest {
  wmClass: string;
  appInfo: GioUnix.DesktopAppInfo;
  match: MatchResult;
}

export interface Writer {
  apply(request: FixRequest): Promise<Nullable<Gio.File>>;
}

export type Nullable<T> = T | null;
