import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { COPY, type Copy, type Locale } from "../i18n.js";

const STORAGE_KEY = "examslice_locale";

const CRAWLER_UA_RE =
  /(?:^|[^a-z0-9_-])(?:Googlebot(?:-Image|-Video|-News)?|GoogleOther|Google-InspectionTool|Mediapartners-Google|Bingbot|BingPreview|Baiduspider|Sogou|Bytespider|YandexBot|DuckDuckBot|Applebot|GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-Web|Claude-SearchBot|Claude-User|anthropic-ai|PerplexityBot|Perplexity-User|meta-externalagent|Slurp|facebookexternalhit|Twitterbot|LinkedInBot|TelegramBot|Slackbot|Discordbot|Chrome-Lighthouse)(?![a-z0-9_-])/i;

export function parseLocaleQueryParam(search: string): Locale | null {
  for (const raw of new URLSearchParams(search).getAll("lang")) {
    const value = raw.trim().toLowerCase();
    if (/^(en|zh)(?:-[a-z0-9]+)*$/.test(value)) return value.startsWith("en") ? "en" : "zh";
  }
  return null;
}

// Strip only language fields so nested URLs and their original encoding survive.
export function withoutLocaleQuery(search: string) {
  const query = search
    .slice(1)
    .split("&")
    .filter((field) => !new URLSearchParams(field).has("lang"))
    .join("&");
  return query ? `?${query}` : "";
}

export function readStoredLocale(): Locale | null {
  try {
    const value = window.localStorage?.getItem(STORAGE_KEY);
    return value === "en" || value === "zh" ? value : null;
  } catch {
    return null;
  }
}

export function saveLocalePreference(locale: Locale) {
  try {
    window.localStorage?.setItem(STORAGE_KEY, locale);
  } catch {
    // Navigation still works if storage is unavailable.
  }
}

export function isEntryPath(path: string) {
  return /^\/(?:(?:en|zh-cn)(?:\/|$))?(?:(?:docs|compare|playground)\/?)?$/i.test(path);
}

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
  const candidates = [...(nav.languages ?? []), nav.language];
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
  if (
    !isEntryPath(pathname) ||
    parseLocaleQueryParam(search) ||
    isExplicitLocalePath(pathname) ||
    isSearchCrawler(navigatorLike?.userAgent)
  ) {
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

/**
 * Resolves the target locale when redirecting from an unknown path (`*`).
 * Explicit `?lang=` or `/en/*` / `/zh-CN/*` prefix takes precedence; otherwise
 * mirrors entry-path preference resolution (`localStorage`, then `navigator.languages`),
 * keeping crawlers on the canonical Chinese root.
 */
export function resolveUnknownRouteLocale(params: {
  pathname: string;
  search: string;
  storedLocale: string | null;
  navigatorLike?: NavigatorLocaleLike;
}): Locale {
  const { pathname, search, storedLocale, navigatorLike } = params;
  const override = parseLocaleQueryParam(search);
  if (override) {
    return override;
  }
  if (isExplicitLocalePath(pathname)) {
    return getLocaleFromPath(pathname);
  }
  if (isSearchCrawler(navigatorLike?.userAgent)) {
    return "zh";
  }
  if (storedLocale === "en") return "en";
  if (storedLocale === "zh") return "zh";
  return detectPreferredLocale(navigatorLike) ?? "zh";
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
  const lastLocation = useRef<string | null>(null);

  const locale: Locale = getLocaleFromPath(location.pathname);

  // Sync <html lang> with active locale for accessibility and browser translation prompts.
  useEffect(() => {
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
    }
  }, [locale]);

  // A query override applies on each navigation. Preferences apply on first entry only.
  useEffect(() => {
    if (lastLocation.current === location.key) return;
    const initial = lastLocation.current === null;
    lastLocation.current = location.key;
    const { pathname, search, hash } = location;
    if (!isEntryPath(pathname)) return;
    const override = parseLocaleQueryParam(search);
    if (override) {
      navigate(
        {
          pathname: buildLocalizedPath(pathname, override),
          search: withoutLocaleQuery(search),
          hash,
        },
        { replace: true },
      );
      return;
    }
    if (!initial || isExplicitLocalePath(pathname) || typeof window === "undefined") return;
    const nav = typeof navigator !== "undefined" ? navigator : undefined;
    if (isSearchCrawler(nav?.userAgent)) return;
    const storedLocale = readStoredLocale();
    const target = resolveInitialAutoRedirectLocale({
      pathname,
      search,
      storedLocale,
      navigatorLike: nav,
    });
    if (target)
      navigate({ pathname: buildLocalizedPath(pathname, target), search, hash }, { replace: true });
  }, [location, navigate]);

  const currentPath = `${location.pathname}${location.search}${location.hash}`;
  const setLocale = useCallback(
    (next: Locale) => {
      saveLocalePreference(next);
      navigate(buildLocalizedPath(currentPath, next));
    },
    [currentPath, navigate],
  );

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
    [locale, alternateLocalePath, setLocale],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside StudioProvider");
  return ctx;
}
