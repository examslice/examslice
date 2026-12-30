import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout.js";
import { StudioProvider } from "./context/StudioContext.js";
import { ComparePage } from "./pages/ComparePage.js";
import { DocsPage } from "./pages/DocsPage.js";
import { HomePage } from "./pages/HomePage.js";
import { PlaygroundPage } from "./pages/PlaygroundPage.js";

export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <StudioProvider>
        <Routes>
          {/* Default English routes (matching oxpage.cc SEO structure) */}
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="playground" element={<PlaygroundPage />} />
            <Route path="docs" element={<DocsPage />} />
            <Route path="compare" element={<ComparePage />} />

            {/* Dedicated /zh-CN/* Chinese routes */}
            <Route path="zh-CN">
              <Route index element={<HomePage />} />
              <Route path="playground" element={<PlaygroundPage />} />
              <Route path="docs" element={<DocsPage />} />
              <Route path="compare" element={<ComparePage />} />
            </Route>

            {/* Case-insensitive /zh-cn redirect */}
            <Route path="zh-cn/*" element={<Navigate to="/zh-CN/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </StudioProvider>
    </BrowserRouter>
  );
}
