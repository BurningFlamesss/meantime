import { createRootRoute, Outlet, HeadContent, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Toaster } from "sonner";
import { PILL_CSS } from "@meantime/shared/pill";

import { StoreProvider } from "../experience/store";
import { COLOR_MODE_SCRIPT, useColorMode } from "../lib/theme";
import { Layout } from "../experience/components/Layout";

import "../index.css";
import "../styles/app.css";
import "../styles/pages.css";
import "../styles/responsive.css";
import "../styles/refresh.css";
import "../styles/workflow.css";
import "../styles/admin.css";
import "../styles/controls.css";
import "../styles/studio.css";
import "../styles/funds.css";
import "../styles/admin-workspace.css";
import "../styles/rewards-path.css";
import "../styles/analytics-edit.css";
import "../styles/security.css";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "MeanTime — Earn during AI wait time" },
    ],
  }),
  component: RootComponent,
});

function RootComponent() {
  return (
    <RootDocument>
      <StoreProvider>
        <Layout>
          <Outlet />
        </Layout>
        <ThemedToaster />
      </StoreProvider>
    </RootDocument>
  );
}

function ThemedToaster() {
  const [mode] = useColorMode();
  return <Toaster theme={mode} position="bottom-right" />;
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    // The colour-mode script sets an attribute React did not render.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: COLOR_MODE_SCRIPT }} />
        <HeadContent />
        {/* The extension's pill stylesheet, verbatim, so web previews match it. */}
        <style dangerouslySetInnerHTML={{ __html: PILL_CSS }} />
      </head>
      <body className="min-h-screen antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
