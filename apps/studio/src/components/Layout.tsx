import { Menu, Star, X } from "lucide-react";
import { type MouseEvent, useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  buildLocalizedPath,
  saveLocalePreference,
  stripLocalePrefix,
  useStudio,
} from "../context/StudioContext.js";
import { applyDocumentSeo } from "../seo.js";
import { BrandLogo } from "./BrandLogo.js";

const GITHUB_STAR_CACHE_KEY = "examslice:github-stars:v1";
const GITHUB_STAR_TTL_MS = 30 * 60 * 1000;

function formatStarCount(count: number): string {
  if (count >= 1000) {
    return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
  }
  return String(count);
}

function readCachedStars(): { count: number; fresh: boolean } | null {
  try {
    const raw = window.localStorage.getItem(GITHUB_STAR_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { count?: unknown; ts?: unknown };
    if (typeof parsed.count !== "number" || typeof parsed.ts !== "number") return null;
    return {
      count: parsed.count,
      fresh: Date.now() - parsed.ts < GITHUB_STAR_TTL_MS,
    };
  } catch {
    return null;
  }
}

function useGitHubStarCount(): number | null {
  const [stars, setStars] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    return readCachedStars()?.count ?? null;
  });

  useEffect(() => {
    if (typeof fetch !== "function") return;
    const cached = readCachedStars();
    if (cached?.fresh) return;

    const controller = new AbortController();
    fetch("https://api.github.com/repos/examslice/examslice", {
      signal: controller.signal,
      headers: { Accept: "application/vnd.github+json" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { stargazers_count?: unknown } | null) => {
        if (data && typeof data.stargazers_count === "number") {
          setStars(data.stargazers_count);
          try {
            window.localStorage.setItem(
              GITHUB_STAR_CACHE_KEY,
              JSON.stringify({ count: data.stargazers_count, ts: Date.now() }),
            );
          } catch {
            // ignore storage quota / private-mode errors
          }
        }
      })
      .catch(() => {
        // silently fall back to cached count or icon-only state
      });

    return () => controller.abort();
  }, []);

  return stars;
}

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
      />
    </svg>
  );
}

function rememberLocale(e: MouseEvent<HTMLAnchorElement>, locale: "zh" | "en") {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
    return;
  saveLocalePreference(locale);
}

export function Layout() {
  const { locale, localizedPath, copy } = useStudio();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const starCount = useGitHubStarCount();

  const baseRoute = stripLocalePrefix(location.pathname);
  const isPlayground = baseRoute === "/playground";
  const enRoute = buildLocalizedPath(`${baseRoute}${location.search}${location.hash}`, "en");
  const zhRoute = buildLocalizedPath(`${baseRoute}${location.search}${location.hash}`, "zh");

  useEffect(() => {
    applyDocumentSeo(location.pathname, locale);
    setMobileMenuOpen(false);
  }, [location.pathname, locale]);

  const navItems = [
    { path: "/", label: copy.navHome },
    { path: "/playground", label: copy.navPlayground },
    { path: "/docs", label: copy.navDocs },
    { path: "/compare", label: copy.navCompare },
  ] as const;

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex min-h-screen flex-col bg-background text-foreground">
        {/* Sticky Responsive Header (oxpage 3-col on desktop, clean hamburger drawer on mobile) */}
        <header className="sticky top-0 z-40 border-b border-border/80 bg-background/95 backdrop-blur-md">
          <div
            className={cn(
              "mx-auto flex h-14 items-center justify-between gap-2 px-3.5 sm:px-6 md:grid md:grid-cols-[auto_1fr_auto] md:gap-3",
              isPlayground ? "max-w-none" : "max-w-[1200px]",
            )}
          >
            {/* Left: Brand + compact runtime pill */}
            <Link to={localizedPath("/")} className="group flex shrink-0 items-center gap-2">
              <BrandLogo
                size={26}
                className="shadow-xs transition-transform duration-200 group-hover:scale-105"
              />
              <span className="text-[15.5px] font-bold tracking-tight">
                Exam<span className="text-primary">Slice</span>
              </span>
              <span className="hidden lg:inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                WebGPU · CPU
              </span>
            </Link>

            {/* Center: Desktop centered navigation */}
            <nav className="hidden items-center justify-center gap-1 md:flex" aria-label="Primary">
              {navItems.map((item) => (
                <Link
                  key={item.path}
                  to={localizedPath(item.path)}
                  aria-current={item.path === baseRoute ? "page" : undefined}
                  className={cn(
                    "inline-flex items-center whitespace-nowrap rounded-full px-3 py-1.5 text-[13.5px] font-medium transition-colors",
                    item.path === baseRoute
                      ? "bg-muted font-semibold text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  {item.label}
                </Link>
              ))}
            </nav>

            {/* Right: [ EN | 中文 ] segmented pill + circular GitHub mark + mobile menu toggle */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <nav
                aria-label="Language"
                className="inline-flex items-center rounded-full bg-muted/85 p-0.5 text-[11.5px] sm:text-xs font-medium"
              >
                <Link
                  to={zhRoute}
                  onClick={(e) => rememberLocale(e, "zh")}
                  aria-current={locale === "zh" ? "page" : undefined}
                  hrefLang="zh-CN"
                  className={cn(
                    "rounded-full px-2 py-1 sm:px-2.5 transition-all",
                    locale === "zh"
                      ? "bg-background font-semibold text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  中文
                </Link>
                <Link
                  to={enRoute}
                  onClick={(e) => rememberLocale(e, "en")}
                  aria-current={locale === "en" ? "page" : undefined}
                  hrefLang="en"
                  className={cn(
                    "rounded-full px-2 py-1 sm:px-2.5 transition-all",
                    locale === "en"
                      ? "bg-background font-semibold text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  EN
                </Link>
              </nav>

              <Tooltip>
                <TooltipTrigger asChild>
                  <a
                    href="https://github.com/examslice/examslice"
                    target="_blank"
                    rel="noreferrer"
                    aria-label={
                      starCount !== null
                        ? `GitHub repository (examslice/examslice), ${starCount} stars`
                        : "GitHub repository (examslice/examslice)"
                    }
                    className={cn(
                      "inline-flex h-8 items-center justify-center rounded-full border border-border/80 bg-background text-foreground/85 transition-colors hover:border-slate-300 hover:bg-muted/70 hover:text-foreground",
                      starCount !== null ? "gap-1.5 px-2.5" : "w-8",
                    )}
                  >
                    <GitHubMark className="size-4 shrink-0" />
                    {starCount !== null ? (
                      <span className="inline-flex items-center gap-1 border-l border-border/90 pl-1.5 font-mono text-[11.5px] font-semibold tabular-nums text-foreground/85">
                        <Star className="size-3 fill-amber-400 text-amber-500" aria-hidden="true" />
                        {formatStarCount(starCount)}
                      </span>
                    ) : null}
                  </a>
                </TooltipTrigger>
                <TooltipContent>
                  {locale === "zh"
                    ? "在 GitHub 点个 Star · examslice/examslice"
                    : "Star on GitHub · examslice/examslice"}
                </TooltipContent>
              </Tooltip>

              <button
                type="button"
                aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="inline-flex size-8 items-center justify-center rounded-full border border-border/80 bg-background text-foreground/85 transition-colors hover:bg-muted/70 md:hidden cursor-pointer"
              >
                {mobileMenuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
              </button>
            </div>
          </div>

          {/* Mobile Dropdown Nav */}
          {mobileMenuOpen ? (
            <nav
              aria-label="Mobile navigation"
              className="border-t border-border/70 bg-background px-3.5 py-2.5 shadow-sm md:hidden"
            >
              <div className="grid grid-cols-2 gap-1.5">
                {navItems.map((item) => (
                  <Link
                    key={item.path}
                    onClick={() => setMobileMenuOpen(false)}
                    to={localizedPath(item.path)}
                    aria-current={item.path === baseRoute ? "page" : undefined}
                    className={cn(
                      "flex items-center justify-center rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      item.path === baseRoute
                        ? "bg-primary/10 font-semibold text-primary"
                        : "bg-muted/50 text-foreground/80 hover:bg-muted",
                    )}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </nav>
          ) : null}
        </header>

        {/* Page Body */}
        <div className="flex-1 min-w-0">
          <Outlet />
        </div>

        {/* Minimal Footer (hidden on full-viewport /playground) */}
        {!isPlayground ? (
          <footer className="border-t border-border/80 bg-muted/20">
            <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-4 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:px-6">
              <div className="flex items-center gap-2">
                <BrandLogo size={20} />
                <span className="font-semibold text-foreground">ExamSlice</span>
                <span>·</span>
                <span>Apache-2.0</span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Link to={localizedPath("/playground")} className="hover:text-foreground">
                  {copy.navPlayground}
                </Link>
                <Link to={localizedPath("/docs")} className="hover:text-foreground">
                  {copy.navDocs}
                </Link>
                <Link to={localizedPath("/compare")} className="hover:text-foreground">
                  {copy.navCompare}
                </Link>
                <a href="/guides/mistake-notebook/" className="hover:text-foreground">
                  {locale === "zh" ? "错题切图指南" : "Guides"}
                </a>
                <a
                  href="https://oxpage.cc/"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-foreground"
                >
                  oxpage
                </a>
                <a
                  href="https://www.npmjs.com/package/examslice"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-foreground"
                >
                  npm
                </a>
                <a
                  href="https://huggingface.co/examslice/examslice-models"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-foreground"
                >
                  Hugging Face
                </a>
                <a
                  href="https://www.modelscope.cn/models/neatfold/examslice-models"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-foreground"
                >
                  ModelScope
                </a>
                <a
                  href="https://gitee.com/neatfold/examslice"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-foreground"
                >
                  Gitee
                </a>
                <a
                  href="https://github.com/examslice/examslice"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-foreground"
                >
                  GitHub
                </a>
                <a href="mailto:ooxpage@gmail.com" className="hover:text-foreground">
                  ooxpage@gmail.com
                </a>
              </div>
            </div>
          </footer>
        ) : null}
      </div>
    </TooltipProvider>
  );
}
