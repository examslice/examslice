import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { COPY, type Copy, type Locale } from "../i18n.js";

const STORAGE_KEY = "examslice_locale";

const CRAWLER_UA_RE =
  /bot|crawl|spider|slurp|mediapartners|lighthouse|bingpreview|duckduckgo|baiduspider|yandex|sogou|bytespider|facebookexternalhit|twitterbot|linkedinbot|whatsapp|telegrambot|slackbot|discordbot|applebot/i;

export interface NavigatorLocaleLike {
  languages?: readonly string[];
  language?: string;
  userAgent?: string;
}

export function getLocaleFromPath(pathname: string): Locale {
  return /^\/en(\/|$)/i.test(pathname) ? "en" : "zh";
}

export function isExplicitLocalePath(pathname: string): boolean {
  return /^\/(?:en|zh-cn)(\/|$)/i.test(pathname);
}

export function isSearchCrawler(userAgent: string | undefined): boolean {
  return Boolean(userAgent && CRAWLER_UA_RE.test(userAgent));
}

/**
 * Detects preferred locale from browser `navigator.languages` (0ms, zero network requests).
 * Returns `null` for search crawlers or non-browser environments so SEO indexing stays untouched.
 */
export function detectPreferredLocale(nav?: NavigatorLocaleLike): Locale | null {
  if (!nav || isSearchCrawler(nav.userAgent)) {
    return null;
  }
  const candidates =
    Array.isArray(nav.languages) && nav.languages.length > 0
      ? nav.languages
      : nav.language
        ? [nav.language]
        : [];
  const primary = candidates.find((entry) => typeof entry === "string" && entry.trim().length > 0);
  if (!primary) {
    return null;
  }
  return /^zh(?:-|$)/i.test(primary.trim()) ? "zh" : "en";
}

/**
 * Resolves whether an unprefixed entry path (`/`, `/playground`, `/docs`, `/compare`)
 * should automatically redirect on initial load:
 * 1. Explicit `/en/*`, `/zh-CN/*`, or `?lang=` always wins (no auto-redirect).
 * 2. Saved manual user preference (`localStorage`) wins over browser language.
 * 3. First-time non-crawler visit to an unprefixed path follows `navigator.languages`.
 */
export function resolveInitialAutoRedirectLocale(params: {
  pathname: string;
  search: string;
  storedLocale: string | null;
  navigatorLike?: NavigatorLocaleLike;
}): Locale | null {
  const { pathname, search, storedLocale, navigatorLike } = params;
  const langParam = new URLSearchParams(search).get("lang")?.trim().toLowerCase();
  if (langParam) {
    return null;
  }
  if (isExplicitLocalePath(pathname)) {
    return null;
  }
  if (storedLocale === "zh") {
    return null;
  }
  if (storedLocale === "en") {
    return "en";
  }
  const detected = detectPreferredLocale(navigatorLike);
  return detected === "en" ? "en" : null;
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
  const autoResolvedRef = useRef(false);

  const locale: Locale = getLocaleFromPath(location.pathname);

  // Sync <html lang> with active locale for accessibility and browser translation prompts.
  useEffect(() => {
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
    }
  }, [locale]);

  // First-visit auto-routing on unprefixed paths: Chinese browsers stay on `/`,
  // non-Chinese browsers seamlessly land on `/en/...` while respecting crawlers & saved preference.
  useEffect(() => {
    if (autoResolvedRef.current) return;
    autoResolvedRef.current = true;
    if (typeof window === "undefined") return;

    let storedLocale: string | null = null;
    try {
      storedLocale = window.localStorage?.getItem(STORAGE_KEY) ?? null;
    } catch {
      storedLocale = null;
    }

    const nav = typeof navigator !== "undefined" ? navigator : undefined;
    const target = resolveInitialAutoRedirectLocale({
      pathname: location.pathname,
      search: location.search,
      storedLocale,
      navigatorLike: nav,
    });
    if (target && target !== locale) {
      const nextUrl = buildLocalizedPath(`${location.pathname}${location.search}${location.hash}`, target);
      navigate(nextUrl, { replace: true });
    }
  }, [locale, location.pathname, location.search, location.hash, navigate]);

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
      window.localStorage?.setItem(STORAGE_KEY, next);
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
