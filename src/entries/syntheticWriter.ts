import type Gio from "gi://Gio";

import type { Nullable, Writer } from "../types.js";
import type { GhostHandler } from "./ghostHandler.js";

export class SyntheticWriter implements Writer {
  constructor(private readonly store: GhostHandler) {}

  // TODO: define the request, FixRequest requires an appInfo that an exe does not have
  async apply(): Promise<Nullable<Gio.File>> {
    return null;
  }
}
