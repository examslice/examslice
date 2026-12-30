import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createExamSlicer, type WebGpuCapability } from "examslice";
import { COPY, detectDefaultLocale, type Copy, type Locale } from "../i18n.js";

const STORAGE_KEY = "examslice_locale";

function resolveInitialLocale(): Locale {
  if (typeof window !== "undefined") {
    const param = new URLSearchParams(window.location.search).get("lang")?.toLowerCase();
    if (param === "zh" || param === "zh-cn") return "zh";
    if (param === "en" || param === "en-us") return "en";
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "zh" || saved === "en") return saved;
    } catch {
      // ignore storage errors
    }
  }
  return detectDefaultLocale();
}

interface StudioContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  copy: Copy;
  capability: WebGpuCapability | null;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => resolveInitialLocale());
  const [capability, setCapability] = useState<WebGpuCapability | null>(null);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore
      }
      const url = new URL(window.location.href);
      url.searchParams.set("lang", next);
      window.history.replaceState(null, "", url.toString());
    }
  };

  useEffect(() => {
    let active = true;
    const probe = createExamSlicer();
    void probe.probeCapability().then((cap) => {
      if (active) setCapability(cap);
    });
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo<StudioContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale: () => setLocale(locale === "zh" ? "en" : "zh"),
      copy: COPY[locale],
      capability,
    }),
    [locale, capability],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside StudioProvider");
  return ctx;
}
