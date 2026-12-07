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

export type EntryMatchType = "ghost" | "synthetic";

export interface MatchResult {
  readonly matchType: MatchType;
  readonly score: number;
  readonly reason: string;
  readonly kind: EntryMatchType;
}

export interface GhostMatchResult extends MatchResult {
  readonly app: MappedApp;
  readonly kind: "ghost";
}

export interface SyntheticMatchResult extends MatchResult {
  readonly exe: Nullable<Gio.File>;
  readonly title: string;
  readonly kind: "synthetic";
}

export type AnyMatchResult = GhostMatchResult | SyntheticMatchResult;

export type MatchType = "deterministic" | "heuristic" | "exeExtractor";

export interface MatchStrategy {
  readonly name: MatchType;
  match(
    win: MappedWindow,
    catalog: AppCatalog,
  ): MaybePromise<Nullable<AnyMatchResult>>;
}

export interface FixRequest<T extends MatchResult> {
  wmClass: string;
  match: T;
}

export interface GhostFixRequest extends FixRequest<GhostMatchResult> {
  appInfo: GioUnix.DesktopAppInfo;
}

export type SyntheticFixRequest = FixRequest<SyntheticMatchResult>;

export interface Writer<T extends FixRequest<MatchResult>> {
  apply(request: T): Promise<Nullable<Gio.File>>;
}

export type Nullable<T> = T | null;

export type MaybePromise<T> = T | Promise<T>;
