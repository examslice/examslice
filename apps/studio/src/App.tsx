import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout.js";
import { StudioProvider } from "./context/StudioContext.js";
import { HomePage } from "./pages/HomePage.js";

const PlaygroundPage = lazy(async () => ({
  default: (await import("./pages/PlaygroundPage.js")).PlaygroundPage,
}));
const DocsPage = lazy(async () => ({ default: (await import("./pages/DocsPage.js")).DocsPage }));
const ComparePage = lazy(async () => ({
  default: (await import("./pages/ComparePage.js")).ComparePage,
}));

export function StudioRoutes() {
  return (
    <Suspense fallback={<div role="status" className="p-6">…</div>}>
      <Routes>
        <Route element={<Layout />}>
          {/* Equal nesting preserves the mounted editor and docs across locale links. */}
          {["", "/en", "/zh-CN"].flatMap((prefix) => [
            <Route key={prefix} path={`${prefix}/`} element={<HomePage />} />,
            <Route key={`${prefix}/playground`} path={`${prefix}/playground`} element={<PlaygroundPage />} />,
            <Route key={`${prefix}/docs`} path={`${prefix}/docs`} element={<DocsPage />} />,
            <Route key={`${prefix}/compare`} path={`${prefix}/compare`} element={<ComparePage />} />,
          ])}
          <Route path="/en/*" element={<Navigate to="/en/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <StudioProvider>
        <StudioRoutes />
      </StudioProvider>
    </BrowserRouter>
  );
}
