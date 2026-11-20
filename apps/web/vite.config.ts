import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiProxy = {
  "/notes": "http://localhost:3333",
  "/vaults": "http://localhost:3333",
  "/nodes": "http://localhost:3333",
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      generatedRouteTree: "./src/route-tree.gen.ts",
      routesDirectory: "./src/pages",
      routeToken: "layout",
      quoteStyle: "double",
    }),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    // The API has no CORS plugin; in development the browser talks to Vite and Vite forwards
    // these requests to the API. Production is expected to serve both from the same origin.
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
  },
});
