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

interface StudioContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  copy: Copy;
  capability: WebGpuCapability | null;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(() => detectDefaultLocale());
  const [capability, setCapability] = useState<WebGpuCapability | null>(null);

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
      toggleLocale: () => setLocale((prev) => (prev === "zh" ? "en" : "zh")),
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
