import { createRootRoute, Outlet, HeadContent, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Toaster } from "sonner";

import { StoreProvider } from "../experience/store";
import { Layout } from "../experience/components/Layout";

import "../index.css";
import "../styles/app.css";
import "../styles/pages.css";
import "../styles/responsive.css";
import "../styles/refresh.css";
import "../styles/workflow.css";
import "../styles/admin.css";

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
        <Toaster theme="dark" position="bottom-right" />
      </StoreProvider>
    </RootDocument>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="min-h-screen antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
