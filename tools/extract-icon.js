// Manual test of src/exe, outside the Shell:
//   npx tsc --outDir build/exe-test
//   gjs -m tools/extract-icon.js "/path/Game.exe" ["/path/Other.exe" ...]
// The PNGs go to build/icons/
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import System from "system";

import { extractPng } from "../build/exe-test/exe/extractPng.js";

const root = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent();
const outDir = root.resolve_relative_path("build/icons");
GLib.mkdir_with_parents(outDir.get_path(), 0o755);

for (const path of System.programArgs) {
  const exe = Gio.File.new_for_commandline_arg(path);
  try {
    const start = GLib.get_monotonic_time();
    const png = await extractPng(exe);
    const ms = ((GLib.get_monotonic_time() - start) / 1000).toFixed(1);
    if (!png) {
      print(`NO ICON  ${path} (${ms} ms)`);
      continue;
    }
    const out = outDir.get_child(exe.get_basename().replace(/\.exe$/i, ".png"));
    GLib.file_set_contents(out.get_path(), png);
    print(`OK       ${path} -> ${out.get_path()} (${ms} ms)`);
  } catch (err) {
    print(`ERROR    ${path}: ${err.message}`);
  }
}
