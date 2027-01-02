// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Layout } from "../src/components/Layout.js";
import {
  isSearchCrawler,
  parseLocaleQueryParam,
  resolveInitialAutoRedirectLocale,
  StudioProvider,
} from "../src/context/StudioContext.js";
import { DocsPage } from "../src/pages/DocsPage.js";
import { getFaq } from "../src/seo-schema.js";

beforeEach(() => {
  vi.stubGlobal("localStorage", new Storage());
});
let url: string;
let navigate: ReturnType<typeof useNavigate>;
let root: Root | undefined;
function Probe({ docs }: { docs: boolean }) {
  const { pathname, search, hash } = useLocation();
  url = pathname + search + hash;
  navigate = useNavigate();
  return docs ? <DocsPage /> : null;
}
async function mount(path: string, lang = "en", docs = false) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("navigator", { languages: [lang] });
  if (root) await act(() => root?.unmount());
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(
      <MemoryRouter initialEntries={[path]}>
        <StudioProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route path="*" element={<Probe docs={docs} />} />
            </Route>
          </Routes>
        </StudioProvider>
      </MemoryRouter>,
    ),
  );
}
afterEach(async () => {
  await act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function link(lang: string) {
  return document.querySelector<HTMLAnchorElement>(
    `nav[aria-label="Language"] a[hreflang="${lang}"]`,
  )!;
}
const key = "examslice_locale";
it("saves ordinary header clicks, preserves encoded URLs and respects both choices on remount", async () => {
  const suffix = "?next=%2FDocs%3Fa%3D1#faq";
  await mount(`/docs${suffix}`);
  expect(url).toBe(`/en/docs${suffix}`);
  const ctrl = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
  let prevented: boolean | undefined;
  document.addEventListener(
    "click",
    (e) => {
      prevented = e.defaultPrevented;
      e.preventDefault();
    },
    { once: true },
  );
  await act(() => {
    link("zh-CN").dispatchEvent(ctrl);
  });
  expect(prevented).toBe(false);
  expect(window.localStorage.getItem(key)).toBeNull();
  expect(url).toBe(`/en/docs${suffix}`);
  await act(() => link("zh-CN").click());
  expect(window.localStorage.getItem(key)).toBe("zh");
  expect(url).toBe(`/docs${suffix}`);
  await mount(url);
  expect(url).toBe(`/docs${suffix}`);
  await act(() => link("en").click());
  expect(window.localStorage.getItem(key)).toBe("en");
  expect(url).toBe(`/en/docs${suffix}`);
  await mount(`/docs${suffix}`, "zh");
  expect(url).toBe(`/en/docs${suffix}`);
});
it("keeps link navigation working with denied storage", async () => {
  vi.stubGlobal("localStorage", {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
  });
  await mount("/en/docs");
  await act(() => link("zh-CN").click());
  expect(url).toBe("/docs");
});
it.each([
  ["/en", "/en/"],
  ["/zh-CN/docs", "/docs"],
])("marks normalized route %s", async (path, href) => {
  await mount(path);
  expect(
    document.querySelector('nav[aria-label="Primary"] [aria-current="page"]')?.getAttribute("href"),
  ).toBe(href);
});
it("applies transient language overrides before prefixes and ignores invalid query values", async () => {
  window.localStorage.setItem(key, "zh");
  await mount("/zh-CN/docs?lang=%20en%20&a=%2f#faq");
  expect(url).toBe("/en/docs?a=%2f#faq");
  expect(window.localStorage.getItem(key)).toBe("zh");
  for (const [value, expected] of [
    ["en-GB", "en"],
    ["zh-Hant-TW", "zh"],
    ["fr", null],
  ])
    expect(parseLocaleQueryParam(`?lang=${value}`)).toBe(expected);
  window.localStorage.setItem(key, "en");
  expect(parseLocaleQueryParam("?lang=fr&lang=%20ZH-cn%20&lang=en")).toBe("zh");
  await mount("/docs?lang=fr#faq", "zh");
  expect(url).toBe("/en/docs?lang=fr#faq");
});
it("matches product tokens and exempts crawlers before storage", () => {
  for (const product of [
    "ChatGPT-User",
    "Googlebot",
    "OAI-SearchBot",
    "GPTBot",
    "PerplexityBot",
    "Claude-Web",
    "YandexBot",
    "DuckDuckBot",
    "meta-externalagent",
  ]) {
    const userAgent = `Mozilla/5.0 (${product}/1.0)`;
    expect(isSearchCrawler(userAgent)).toBe(true);
    expect(
      resolveInitialAutoRedirectLocale({
        pathname: "/docs",
        search: "",
        storedLocale: "en",
        navigatorLike: { userAgent },
      }),
    ).toBeNull();
  }
  for (const ua of ["DuckDuckGo/7", "YandexBrowser", "Robot", "NotGooglebot", "GPTBotFake"])
    expect(isSearchCrawler(ua)).toBe(false);
  expect(
    resolveInitialAutoRedirectLocale({ pathname: "/missing", search: "", storedLocale: "en" }),
  ).toBeNull();
});
it("synchronizes visible FAQ, section buttons, history and language", async () => {
  await mount("/en/docs?a=b#faq", "en", true);
  for (const item of getFaq("en")) {
    expect(document.querySelector("article")?.textContent).toContain(item.q);
    expect(document.querySelector("article")?.textContent).toContain(item.a);
  }
  expect(document.querySelector('aside [aria-current="page"]')?.textContent).toBe("FAQ");
  await act(() => document.querySelector<HTMLButtonElement>("article button")!.click());
  expect(url).toBe("/en/docs?a=b#architecture");
  await act(async () => navigate(-1));
  expect(url).toBe("/en/docs?a=b#faq");
  await act(() => link("zh-CN").click());
  expect(url).toBe("/docs?a=b#faq");
  expect(document.querySelector("article")?.textContent).toContain(getFaq("zh")[0]!.q);
});

it("renders unique SVG gradient IDs across multiple BrandLogo instances (Header and Footer)", async () => {
  await mount("/en/docs", "en", false);
  const gradients = [...document.querySelectorAll("svg linearGradient")];
  expect(gradients.length).toBeGreaterThanOrEqual(6);
  const ids = gradients.map((el) => el.getAttribute("id"));
  expect(ids.every((id) => typeof id === "string" && id.length > 0)).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
  const svgs = [...document.querySelectorAll("svg")].filter(
    (svg) => svg.querySelectorAll("linearGradient").length === 3,
  );
  expect(svgs.length).toBeGreaterThanOrEqual(2);
  for (const svg of svgs) {
    const localIds = [...svg.querySelectorAll("linearGradient")].map((g) => g.getAttribute("id")!);
    const html = svg.innerHTML;
    for (const id of localIds) {
      expect(html).toContain(`url(#${id})`);
    }
  }
});
