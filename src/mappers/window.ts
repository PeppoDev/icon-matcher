import type Meta from "gi://Meta";
import { HeuristicWindow, MappedWindow } from "../types.js";
import { normalize } from "../utils/normalize.js";
import { steamGameIdFromWmClass } from "../utils/steam.js";

export function toMappedWindow(win: Meta.Window): MappedWindow {
  return {
    wmClass: win.get_wm_class() ?? "",
    appId: win.get_gtk_application_id() ?? "",
    title: win.get_title() ?? "",
    pid: win.get_pid(),
  };
}

export function toHeuristicWindow(win: MappedWindow): HeuristicWindow {
  return {
    wm: win.wmClass.toLowerCase().trim(),
    appId: win.appId.toLowerCase().trim(),
    title: normalize(win.title),
    steamGameId: steamGameIdFromWmClass(win.wmClass),
  };
}
