import { createRouter, RouterProvider } from "@tanstack/react-router";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { routeTree } from "./routeTree.gen";
import "./styles.css";

// Dev only: `import.meta.env.DEV` is false in production builds, so the panel is tree-shaken out.
const AppDevtools = import.meta.env.DEV ? lazy(() => import("./devtools")) : () => null;

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <RouterProvider router={router} />
      <Suspense>
        <AppDevtools />
      </Suspense>
    </StrictMode>,
  );
}
