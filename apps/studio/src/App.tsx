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
          {/* Default Chinese routes (/) */}
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="playground" element={<PlaygroundPage />} />
            <Route path="docs" element={<DocsPage />} />
            <Route path="compare" element={<ComparePage />} />

            {/* Dedicated /en/* English routes */}
            <Route path="en">
              <Route index element={<HomePage />} />
              <Route path="playground" element={<PlaygroundPage />} />
              <Route path="docs" element={<DocsPage />} />
              <Route path="compare" element={<ComparePage />} />
            </Route>

            {/* Backward-compatible /zh-CN/* Chinese routes */}
            <Route path="zh-CN">
              <Route index element={<HomePage />} />
              <Route path="playground" element={<PlaygroundPage />} />
              <Route path="docs" element={<DocsPage />} />
              <Route path="compare" element={<ComparePage />} />
            </Route>

            {/* Case-insensitive /zh-cn redirect */}
            <Route path="zh-cn/*" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </StudioProvider>
    </BrowserRouter>
  );
}
