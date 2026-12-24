import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Language } from "./settings";
import {
  readAlwaysOnTop,
  readGlobalSettings,
  writeAlwaysOnTop,
  writeGlobalSettings,
} from "./settings";
import { isTauri,setFreeAlwaysOnTop,WINDOW_TOPMOST_RECOVERED_EVENT } from "./window";

interface GlobalContextValue {
  language: Language;
  setLanguage: (language: Language) => void;
  alwaysOnTop: boolean;
  toggleAlwaysOnTop: () => Promise<void>;
}

const GlobalContext = createContext<GlobalContextValue | null>(null);

export function GlobalProvider({ children }: { children?: ReactNode }) {
  const [settings, setSettings] = useState(() => readGlobalSettings());
  const [alwaysOnTop, setAlwaysOnTop] = useState(() => readAlwaysOnTop());
  useEffect(() => {
    const recovered = () => setAlwaysOnTop(true);
    window.addEventListener(WINDOW_TOPMOST_RECOVERED_EVENT, recovered);
    return () => window.removeEventListener(WINDOW_TOPMOST_RECOVERED_EVENT, recovered);
  }, []);

  // tauri.conf.json hardcodes alwaysOnTop so the orb never starts behind other
  // windows. Re-apply the persisted choice once at startup, otherwise a user
  // who unpinned the window would see it pinned again after a restart while the
  // toggle still reads "off".
  useEffect(() => {
    if (!isTauri()) return;
    void (async () => {
      try {
        await setFreeAlwaysOnTop(readAlwaysOnTop());
      } catch {
        /* Native window unavailable. */
      }
    })();
  }, []);

  const setLanguage = useCallback((language: Language) => {
    const next = { language };
    setSettings(next);
    writeGlobalSettings(next);
  }, []);

  const toggleAlwaysOnTop = useCallback(async () => {
    const next = !alwaysOnTop;
    if (isTauri()) {
      try {
        writeAlwaysOnTop(next);await setFreeAlwaysOnTop(next);
      } catch {
        writeAlwaysOnTop(alwaysOnTop);return;
      }
    }
    setAlwaysOnTop(next);
    writeAlwaysOnTop(next);
  }, [alwaysOnTop]);

  const value = useMemo(
    () => ({
      language: settings.language,
      setLanguage,
      alwaysOnTop,
      toggleAlwaysOnTop,
    }),
    [settings.language, setLanguage, alwaysOnTop, toggleAlwaysOnTop],
  );

  return <GlobalContext.Provider value={value}>{children}</GlobalContext.Provider>;
}

export function useGlobal(): GlobalContextValue {
  const context = useContext(GlobalContext);
  if (!context) throw new Error("useGlobal must be used within GlobalProvider");
  return context;
}
