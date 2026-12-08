import type GLib from "gi://GLib";

import type { Nullable } from "../types.js";
import { DESKTOP_GROUP } from "./metadata.js";

// get_string throws when the key is missing
export function getString(
  keyFile: GLib.KeyFile,
  key: string,
): Nullable<string> {
  try {
    return keyFile.get_string(DESKTOP_GROUP, key);
  } catch {
    return null;
  }
}

// has_key is not introspectable in GJS
export function removeKey(keyFile: GLib.KeyFile, key: string) {
  const [keys] = keyFile.get_keys(DESKTOP_GROUP);
  if (keys.includes(key)) keyFile.remove_key(DESKTOP_GROUP, key);
}
