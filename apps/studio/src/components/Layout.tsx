import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { BookOpen, ExternalLink, Home, Layers, Scale } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useStudio } from "../context/StudioContext.js";

export function Layout() {
  const { locale, toggleLocale, copy, capability } = useStudio();
  const location = useLocation();
  const isPlayground = location.pathname === "/playground";

  const navItems = [
    { to: "/", label: copy.navHome, icon: Home, end: true },
    { to: "/playground", label: copy.navPlayground, icon: Layers, end: false },
    { to: "/docs", label: copy.navDocs, icon: BookOpen, end: false },
    { to: "/compare", label: copy.navCompare, icon: Scale, end: false },
  ] as const;

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex min-h-screen flex-col bg-background text-foreground">
        {/* Sticky Minimal Navbar */}
        <header className="sticky top-0 z-40 h-14 border-b border-border/80 bg-background/90 backdrop-blur-md">
          <div
            className={cn(
              "mx-auto flex h-full items-center justify-between gap-4 px-4 sm:px-6",
              isPlayground ? "max-w-none" : "max-w-[1280px]",
            )}
          >
            <div className="flex items-center gap-6">
              <Link to="/" className="flex items-center gap-2.5">
                <span className="inline-flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M5 7H19M5 12H12M5 17H14M15.5 11.5L18.5 14.5L15.5 17.5"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="text-[15px] font-bold tracking-tight">ExamSlice</span>
                <Badge variant="muted" className="hidden lg:inline-flex font-mono text-[10.5px]">
                  {copy.brandTag}
                </Badge>
              </Link>

              <nav className="flex items-center gap-1" aria-label="Primary">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) =>
                        cn(
                          "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs sm:text-sm font-medium transition-colors",
                          isActive
                            ? "bg-primary/10 text-primary"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )
                      }
                    >
                      <Icon className="size-3.5 hidden sm:inline" />
                      {item.label}
                    </NavLink>
                  );
                })}
              </nav>
            </div>

            <div className="flex items-center gap-2">
              <Badge
                variant={capability?.webgpuSupported ? "emerald" : "amber"}
                className="hidden md:inline-flex gap-1.5 px-2.5 py-1 text-[11px]"
                title={capability?.adapterName ?? ""}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    capability?.webgpuSupported ? "bg-emerald-500" : "bg-amber-500",
                  )}
                />
                {capability
                  ? capability.webgpuSupported
                    ? copy.webgpuReady
                    : copy.wasmReady
                  : copy.probingGpu}
              </Badge>

              <Button variant="ghost" size="sm" onClick={toggleLocale}>
                {locale === "zh" ? "EN" : "中文"}
              </Button>

              <Button variant="outline" size="sm" asChild className="hidden sm:inline-flex">
                <a
                  href="https://github.com/examslice/examslice"
                  target="_blank"
                  rel="noreferrer"
                >
                  GitHub
                  <ExternalLink className="size-3" />
                </a>
              </Button>
            </div>
          </div>
        </header>

        {/* Page Body */}
        <div className="flex-1">
          <Outlet />
        </div>

        {/* Clean Multi-Column Open-Source Footer (hidden on full-viewport /playground) */}
        {!isPlayground ? (
          <footer className="border-t border-border bg-muted/30">
            <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6">
              <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-2.5 lg:col-span-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground text-xs font-bold">
                      E
                    </span>
                    <span className="text-sm font-bold">ExamSlice</span>
                    <Badge variant="muted" className="font-mono text-[10px]">
                      Apache-2.0
                    </Badge>
                  </div>
                  <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                    {locale === "zh"
                      ? "面向浏览器的本地优先 WebGPU 试卷切题与多级嵌套结构引擎。零后端部署、100% 本地隐私推理，由 3.35 MB Pure-2D 版面图网络驱动。"
                      : "Local-first WebGPU exam splitting and multi-level hierarchy engine for the browser. Zero backend, 100% private inference powered by a 3.35 MB Pure-2D Layout-Graph Transformer."}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-foreground">
                    {locale === "zh" ? "站点导航" : "Navigation"}
                  </div>
                  <ul className="space-y-1.5 text-xs text-muted-foreground">
                    <li>
                      <Link to="/playground" className="hover:text-foreground">
                        {copy.navPlayground}
                      </Link>
                    </li>
                    <li>
                      <Link to="/docs" className="hover:text-foreground">
                        {copy.navDocs}
                      </Link>
                    </li>
                    <li>
                      <Link to="/compare" className="hover:text-foreground">
                        {copy.navCompare}
                      </Link>
                    </li>
                  </ul>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-foreground">
                    {locale === "zh" ? "开源生态" : "Open Source"}
                  </div>
                  <ul className="space-y-1.5 text-xs text-muted-foreground">
                    <li>
                      <a
                        href="https://github.com/examslice/examslice"
                        target="_blank"
                        rel="noreferrer"
                        className="hover:text-foreground"
                      >
                        GitHub Repository
                      </a>
                    </li>
                    <li>
                      <a
                        href="https://github.com/examslice/examslice/blob/main/CONTRIBUTING.md"
                        target="_blank"
                        rel="noreferrer"
                        className="hover:text-foreground"
                      >
                        {locale === "zh" ? "贡献指南 (Contributing)" : "Contributing Guide"}
                      </a>
                    </li>
                    <li>
                      <a
                        href="https://github.com/examslice/examslice/blob/main/LICENSE"
                        target="_blank"
                        rel="noreferrer"
                        className="hover:text-foreground"
                      >
                        Apache-2.0 License
                      </a>
                    </li>
                  </ul>
                </div>
              </div>

              <div className="mt-8 border-t border-border/70 pt-5 text-xs text-muted-foreground">
                {copy.footerNote}
              </div>
            </div>
          </footer>
        ) : null}
      </div>
    </TooltipProvider>
  );
}
