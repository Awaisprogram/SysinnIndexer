import { UI_STORE } from "./constants";

export interface UiPrefs {
  theme: "light" | "dark";
  current: string;
  lastSeen: string;
}

const DEFAULTS: UiPrefs = { theme: "light", current: "", lastSeen: new Date(0).toISOString() };

/** Only harmless UI preferences live in localStorage. All business data comes from the server. */
export function loadUiPrefs(): UiPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(UI_STORE) || "null");
    return saved && typeof saved === "object" ? { ...DEFAULTS, ...saved } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export function saveUiPrefs(p: UiPrefs) {
  try {
    localStorage.setItem(UI_STORE, JSON.stringify(p));
  } catch {
    /* storage unavailable: ignore */
  }
}

export function clearUiPrefs() {
  try {
    localStorage.removeItem(UI_STORE);
    localStorage.removeItem("indexpilot.v1"); // legacy mock state
  } catch {
    /* ignore */
  }
}
