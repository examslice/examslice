import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { stripLocalePrefix, useStudio } from "../context/StudioContext.js";
import { applyDocumentSeo } from "../seo.js";
import { BrandLogo } from "./BrandLogo.js";

export function Layout() {
  const { locale, alternateLocalePath, localizedPath, copy } = useStudio();
  const location = useLocation();
  const baseRoute = stripLocalePrefix(location.pathname);
  const isPlayground = baseRoute === "/playground";

  useEffect(() => {
    applyDocumentSeo(location.pathname, locale);
  }, [location.pathname, locale]);

  const navItems = [
    { to: localizedPath("/"), label: copy.navHome, end: true },
    { to: localizedPath("/playground"), label: copy.navPlayground, end: false },
    { to: localizedPath("/docs"), label: copy.navDocs, end: false },
    { to: localizedPath("/compare"), label: copy.navCompare, end: false },
  ] as const;

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex min-h-screen flex-col bg-background text-foreground">
        {/* Sticky Minimal Navbar (oxpage-aligned clean chrome) */}
        <header className="sticky top-0 z-40 h-14 border-b border-border/80 bg-background/90 backdrop-blur-md">
          <div
            className={cn(
              "mx-auto flex h-full items-center justify-between gap-4 px-4 sm:px-6",
              isPlayground ? "max-w-none" : "max-w-[1200px]",
            )}
          >
            <div className="flex items-center gap-6">
              <Link to={localizedPath("/")} className="group flex items-center gap-2.5">
                <BrandLogo
                  size={28}
                  className="shadow-xs transition-transform duration-200 group-hover:scale-105"
                />
                <span className="text-[15.5px] font-bold tracking-tight">
                  Exam<span className="text-primary">Slice</span>
                </span>
              </Link>

              <nav className="flex items-center gap-1" aria-label="Primary">
                {navItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        "inline-flex items-center rounded-full px-3 py-1.5 text-xs sm:text-[13.5px] font-medium transition-colors",
                        isActive
                          ? "bg-primary/10 text-primary"
                          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                      )
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
              </nav>
            </div>

            {/* Minimal oxpage-style right controls: EN/中文 + rounded-full GitHub ↗ */}
            <div className="flex items-center gap-3">
              <Link
                to={alternateLocalePath}
                className="px-1.5 py-1 text-sm font-medium text-foreground/80 transition-colors hover:text-primary"
                hrefLang={locale === "zh" ? "en" : "zh-CN"}
              >
                {locale === "zh" ? "EN" : "中文"}
              </Link>

              <a
                href="https://github.com/examslice/examslice"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3.5 py-1.5 text-sm font-medium text-foreground shadow-2xs transition-colors hover:border-slate-300 hover:bg-muted/50"
              >
                GitHub
                <ExternalLink className="size-3.5 text-muted-foreground" />
              </a>
            </div>
          </div>
        </header>

        {/* Page Body */}
        <div className="flex-1">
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

              <div className="flex flex-wrap items-center gap-4">
                <Link to={localizedPath("/playground")} className="hover:text-foreground">
                  {copy.navPlayground}
                </Link>
                <Link to={localizedPath("/docs")} className="hover:text-foreground">
                  {copy.navDocs}
                </Link>
                <Link to={localizedPath("/compare")} className="hover:text-foreground">
                  {copy.navCompare}
                </Link>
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
                  href="https://github.com/examslice/examslice"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-foreground"
                >
                  GitHub
                </a>
              </div>
            </div>
          </footer>
        ) : null}
      </div>
    </TooltipProvider>
  );
}
