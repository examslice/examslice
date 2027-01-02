import type { Locale } from "./i18n.js";
import { stripLocalePrefix } from "./context/StudioContext.js";
import seoRoutes from "./seo-routes.json";

export interface RouteSeoMeta {
  title: string;
  description: string;
  keywords: string;
}

const SITE_ORIGIN = "https://examslice.cc";
const ROUTE_SEO = seoRoutes as Record<string, Record<Locale, RouteSeoMeta>>;

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel: string, href: string, hreflang?: string): void {
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.head.querySelector<HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    if (hreflang) el.setAttribute("hreflang", hreflang);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

export function applyDocumentSeo(pathname: string, locale: Locale): void {
  if (typeof document === "undefined") return;
  const baseRoute = stripLocalePrefix(pathname).replace(/\/+$/, "") || "/";
  const routeEntry = ROUTE_SEO[baseRoute] ?? ROUTE_SEO["/"]!;
  const meta = routeEntry[locale];

  document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
  document.title = meta.title;

  upsertMeta("name", "description", meta.description);
  upsertMeta("name", "keywords", meta.keywords);

  const zhUrl = baseRoute === "/" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${baseRoute}`;
  const enUrl = baseRoute === "/" ? `${SITE_ORIGIN}/en/` : `${SITE_ORIGIN}/en${baseRoute}`;
  const canonicalUrl = locale === "en" ? enUrl : zhUrl;

  upsertLink("canonical", canonicalUrl);
  upsertLink("alternate", zhUrl, "zh-CN");
  upsertLink("alternate", enUrl, "en");
  upsertLink("alternate", zhUrl, "x-default");

  upsertMeta("property", "og:title", meta.title);
  upsertMeta("property", "og:description", meta.description);
  upsertMeta("property", "og:locale", locale === "zh" ? "zh_CN" : "en_US");
  upsertMeta("property", "og:locale:alternate", locale === "zh" ? "en_US" : "zh_CN");
  upsertMeta("property", "og:url", canonicalUrl);

  upsertMeta("name", "twitter:title", meta.title);
  upsertMeta("name", "twitter:description", meta.description);

  const jsonLdEl = document.getElementById("examslice-jsonld");
  if (jsonLdEl) {
    jsonLdEl.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "ExamSlice",
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Web Browser (WebGPU, WebAssembly CPU)",
      softwareVersion: __EXAMSLICE_VERSION__,
      license: "https://www.apache.org/licenses/LICENSE-2.0",
      url: canonicalUrl,
      codeRepository: "https://github.com/examslice/examslice",
      inLanguage: locale === "zh" ? ["zh-CN", "en"] : ["en", "zh-CN"],
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: locale === "zh" ? "CNY" : "USD",
      },
      description: meta.description,
    });
  }
}
