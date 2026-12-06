import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tsConfigPaths from "vite-tsconfig-paths";
import { docsDevServer } from "./docs-dev.ts";
import { adminHostDev } from "./admin-host-dev.ts";

export default defineConfig({
  plugins: [adminHostDev(), docsDevServer(), tanstackStart(), react()],
});
