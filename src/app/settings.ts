export type Language = "zh" | "en";

export interface GlobalSettings {
  language: Language;
}

const GLOBAL_SETTINGS_KEY = "ashare-codex:global-settings:v1";
const TOP_KEY = "ashare-codex:always-on-top:v1";
const ACTIVE_MODULE_KEY = "ashare-codex:active-module:v1";
const POSITION_KEY = "ashare-codex:position:v1";

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = { language: "zh" };

export function readGlobalSettings(): GlobalSettings {
  try {
    const stored = JSON.parse(
      localStorage.getItem(GLOBAL_SETTINGS_KEY) ?? "{}",
    ) as Partial<GlobalSettings>;
    return { language: stored.language === "en" ? "en" : "zh" };
  } catch {
    return DEFAULT_GLOBAL_SETTINGS;
  }
}

export function writeGlobalSettings(settings: GlobalSettings): void {
  try {
    localStorage.setItem(GLOBAL_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* Storage is optional. */
  }
}

export function readAlwaysOnTop(): boolean {
  return localStorage.getItem(TOP_KEY) !== "0";
}

export function writeAlwaysOnTop(value: boolean): void {
  try {
    localStorage.setItem(TOP_KEY, value ? "1" : "0");
  } catch {
    /* Storage is optional. */
  }
}

export function readActiveModule(): string | null {
  return localStorage.getItem(ACTIVE_MODULE_KEY);
}

export function writeActiveModule(id: string): void {
  try {
    localStorage.setItem(ACTIVE_MODULE_KEY, id);
  } catch {
    /* Storage is optional. */
  }
}

export function readPosition(): { x: number; y: number } | null {
  try {
    const raw = localStorage.getItem(POSITION_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as { x: number; y: number };
    return Number.isFinite(value.x) && Number.isFinite(value.y) ? value : null;
  } catch {
    return null;
  }
}

export function writePosition(x: number, y: number): void {
  try {
    localStorage.setItem(POSITION_KEY, JSON.stringify({ x, y }));
  } catch {
    /* Storage is optional. */
  }
}

export type Presentation = "mini" | "card";
const PRESENTATION_KEY="ashare-codex:presentation:v1";
export function readPresentation(moduleId:string,fallback:Presentation="mini"):Presentation {
 try{const value=JSON.parse(localStorage.getItem(PRESENTATION_KEY)??"{}")?.[moduleId];
  if(value===undefined)return fallback;
  // Legacy pill and invalid explicit preferences migrate to the compact mini.
  return value==="card"?"card":"mini";
 }catch{return fallback;}
}
export function writePresentation(moduleId:string,value:Presentation):void {
 try{let stored:Record<string,Presentation>={};
  try{stored=JSON.parse(localStorage.getItem(PRESENTATION_KEY)??"{}");}catch{/* Recover malformed preferences. */}
  localStorage.setItem(PRESENTATION_KEY,JSON.stringify({...stored,[moduleId]:value}));
 }catch{/* Preferences are optional; no native identity is stored. */}
}
