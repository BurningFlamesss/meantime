import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

/** The console's own host: admin.meantime.tech, admin.localhost locally. */
function isAdminHost(url: URL): boolean {
  return url.hostname.startsWith("admin.");
}

export function getRouter() {
  return createRouter({
    routeTree,
    // The console is the whole admin host, so it lives at its root
    // (admin.meantime.tech/?section=payouts), not under a repeated /admin.
    // The route file stays routes/admin.tsx: it keeps /admin on the main
    // site's router, where 127.0.0.1:3000/admin still opens it locally.
    rewrite: {
      input: ({ url }) => {
        if (!isAdminHost(url) || url.pathname !== "/") return undefined;
        url.pathname = "/admin";
        return url;
      },
      output: ({ url }) => {
        if (!isAdminHost(url) || url.pathname !== "/admin") return undefined;
        url.pathname = "/";
        return url;
      },
    },
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
