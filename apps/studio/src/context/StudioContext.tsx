import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { COPY, type Copy, type Locale } from "../i18n.js";

const STORAGE_KEY = "examslice_locale";

export function getLocaleFromPath(pathname: string): Locale {
  return /^\/en(\/|$)/i.test(pathname) ? "en" : "zh";
}

export function stripLocalePrefix(pathname: string): string {
  const stripped = pathname.replace(/^\/(?:en|zh-cn)(?=\/|$)/i, "").replace(/\/+$/, "");
  if (!stripped) return "/";
  return (stripped.startsWith("/") ? stripped : `/${stripped}`).toLowerCase();
}

export function buildLocalizedPath(pathWithQuery: string, locale: Locale): string {
  const split = pathWithQuery.search(/[?#]/);
  const clean = stripLocalePrefix(split < 0 ? pathWithQuery : pathWithQuery.slice(0, split));
  const suffix = split < 0 ? "" : pathWithQuery.slice(split);
  return (locale === "en" ? `/en${clean}` : clean) + suffix;
}

interface StudioContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  alternateLocalePath: string;
  localizedPath: (path: string) => string;
  copy: Copy;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();

  const locale: Locale = getLocaleFromPath(location.pathname);

  // Redirect legacy ?lang=zh / ?lang=en URLs cleanly to path-based routes
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const langParam = params.get("lang")?.toLowerCase();
    if (!langParam) return;
    if (langParam === "zh" || langParam === "zh-cn" || langParam === "en" || langParam === "en-us") {
      const targetLocale: Locale = langParam.startsWith("zh") ? "zh" : "en";
      // Keep the original encoding (including nested URLs) for every other key.
      const query = location.search.slice(1).split("&")
        .filter((field) => !new URLSearchParams(field).has("lang"))
        .join("&");
      navigate({
        pathname: buildLocalizedPath(location.pathname, targetLocale),
        search: query ? `?${query}` : "",
        hash: location.hash,
      }, { replace: true });
    }
  }, [location.pathname, location.search, location.hash, navigate]);

  const currentPath = `${location.pathname}${location.search}${location.hash}`;
  const setLocale = (next: Locale) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
    navigate(buildLocalizedPath(currentPath, next));
  };

  const alternateLocalePath = buildLocalizedPath(currentPath, locale === "zh" ? "en" : "zh");

  const value = useMemo<StudioContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale: () => setLocale(locale === "zh" ? "en" : "zh"),
      alternateLocalePath,
      localizedPath: (path: string) => buildLocalizedPath(path, locale),
      copy: COPY[locale],
    }),
    [locale, alternateLocalePath, location.pathname, location.search, location.hash],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside StudioProvider");
  return ctx;
}
