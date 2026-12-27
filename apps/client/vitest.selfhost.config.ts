import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: {
      "@/public-demo/public-demo-provider": path.resolve(
        __dirname,
        "src/deployment/public-demo-provider.tsx",
      ),
      "@/public-demo/public-demo-runtime": path.resolve(
        __dirname,
        "src/deployment/public-demo-runtime.ts",
      ),
      "@/public-demo/use-viewer-session": path.resolve(
        __dirname,
        "src/deployment/use-viewer-session.ts",
      ),
      "@": path.resolve(__dirname, "src"),
      "@shared": path.resolve(__dirname, "../../packages/shared"),
      "@deployment/client-bootstrap": path.resolve(
        __dirname,
        "src/deployment/client-bootstrap.ts",
      ),
      "@deployment/managed-ui": path.resolve(
        __dirname,
        "src/deployment/managed-ui.tsx",
      ),
      "@deployment/managed-messages": path.resolve(
        __dirname,
        "src/deployment/managed-messages.ts",
      ),
      "@deployment/auth-client-plugins": path.resolve(
        __dirname,
        "src/deployment/auth-client-plugins.ts",
      ),
      "@deployment/analytics": path.resolve(
        __dirname,
        "src/deployment/analytics.ts",
      ),
      "@deployment/provider-catalog": path.resolve(
        __dirname,
        "src/deployment/provider-catalog.ts",
      ),
      "@deployment/provider-presentation": path.resolve(
        __dirname,
        "src/deployment/provider-presentation.ts",
      ),
      "@deployment/route-policy": path.resolve(
        __dirname,
        "src/deployment/route-policy.ts",
      ),
      "@deployment/registration-attribution": path.resolve(
        __dirname,
        "src/deployment/registration-attribution.ts",
      ),
      "@deployment/map-engine": path.resolve(
        __dirname,
        "src/deployment/map-engine.ts",
      ),
      "@deployment/exercise-illustrations": path.resolve(
        __dirname,
        "src/deployment/exercise-illustrations.ts",
      ),
      "next/navigation": path.resolve(
        __dirname,
        "node_modules/next/navigation.js",
      ),
      "server-only": path.resolve(__dirname, "vitest.server-only.ts"),
    },
  },
  ssr: { noExternal: ["next-intl"] },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: [...configDefaults.exclude],
  },
});
