import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { createExamSlicer, type WebGpuCapability } from "examslice";
import { COPY, type Copy, type Locale } from "../i18n.js";

const STORAGE_KEY = "examslice_locale";

export function getLocaleFromPath(pathname: string): Locale {
  return /^\/zh-cn(\/|$)/i.test(pathname) ? "zh" : "en";
}

export function stripLocalePrefix(pathname: string): string {
  const stripped = pathname.replace(/^\/zh-cn(?=\/|$)/i, "").replace(/\/+$/, "");
  if (!stripped) return "/";
  return stripped.startsWith("/") ? stripped : `/${stripped}`;
}

export function buildLocalizedPath(pathWithQuery: string, locale: Locale): string {
  const [rawPath = "/", rawQuery] = pathWithQuery.split("?");
  const clean = stripLocalePrefix(rawPath).replace(/\/+$/, "") || "/";
  const localized =
    locale === "zh"
      ? clean === "/"
        ? "/zh-CN/"
        : `/zh-CN${clean}`
      : clean;
  return rawQuery ? `${localized}?${rawQuery}` : localized;
}

interface StudioContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  alternateLocalePath: string;
  localizedPath: (path: string) => string;
  copy: Copy;
  capability: WebGpuCapability | null;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [capability, setCapability] = useState<WebGpuCapability | null>(null);

  const locale: Locale = getLocaleFromPath(location.pathname);

  // Redirect legacy ?lang=zh / ?lang=en URLs cleanly to path-based routes
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const langParam = params.get("lang")?.toLowerCase();
    if (!langParam) return;
    if (langParam === "zh" || langParam === "zh-cn" || langParam === "en" || langParam === "en-us") {
      const targetLocale: Locale = langParam.startsWith("zh") ? "zh" : "en";
      params.delete("lang");
      const query = params.toString();
      const targetPath = buildLocalizedPath(
        `${stripLocalePrefix(location.pathname)}${query ? `?${query}` : ""}`,
        targetLocale,
      );
      navigate(targetPath, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  const setLocale = (next: Locale) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
    const baseRoute = stripLocalePrefix(location.pathname);
    const nextPath = buildLocalizedPath(
      `${baseRoute}${location.search}`,
      next,
    );
    navigate(nextPath);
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

  const alternateLocalePath = useMemo(() => {
    const next: Locale = locale === "zh" ? "en" : "zh";
    return buildLocalizedPath(`${stripLocalePrefix(location.pathname)}${location.search}`, next);
  }, [locale, location.pathname, location.search]);

  const value = useMemo<StudioContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale: () => setLocale(locale === "zh" ? "en" : "zh"),
      alternateLocalePath,
      localizedPath: (path: string) => buildLocalizedPath(path, locale),
      copy: COPY[locale],
      capability,
    }),
    [locale, alternateLocalePath, capability, location.pathname, location.search],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside StudioProvider");
  return ctx;
}
