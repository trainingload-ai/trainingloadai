import { createRequire } from "node:module";
import { createMDX } from "fumadocs-mdx/next";
import createNextIntlPlugin from "next-intl/plugin";
import { fileURLToPath } from "node:url";
import { createSiteSecurityHeaders } from "./security-headers.mjs";
import { PRODUCT_SCREENSHOT_SEARCH } from "./src/lib/product-screenshot-url.mjs";
import {
  isDocsTelemetryEnabled,
  isSelfHostedDocs,
} from "./src/lib/telemetry-config.mjs";

const { loadEnvConfig } = createRequire(import.meta.url)("@next/env");
const withMDX = createMDX();
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");
const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

// Next 只自动加载 apps/docs/.env*。本地 API/App 端口写在仓库根 .env（例如 3011/3012）。
// 不覆盖 process.env 里已有的值，所以 Vercel/CI 注入的变量仍然优先。
loadEnvConfig(repoRoot);

const nextBuildCpus = Number.parseInt(process.env.NEXT_BUILD_CPUS ?? "", 10);
const nextDistDir = process.env.NEXT_DIST_DIR?.trim();
const selfHosted = isSelfHostedDocs();
const telemetryEnabled = isDocsTelemetryEnabled();
const configuredDemoHost = process.env.NEXT_PUBLIC_DEMO_HOST?.trim();
const validDemoHost =
  configuredDemoHost && /^[a-z0-9.-]+(?::\d+)?$/i.test(configuredDemoHost)
    ? configuredDemoHost
    : "demo.trainingload.ai";
const demoFrameProtocol = /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(
  validDemoHost,
)
  ? "http"
  : "https";
const siteSecurityHeaders = createSiteSecurityHeaders({
  allowDemoFrame: !selfHosted,
  allowDevelopmentEval: process.env.NODE_ENV === "development",
  allowManagedApi: !selfHosted,
  allowTelemetry: telemetryEnabled,
  demoFrameOrigin: `${demoFrameProtocol}://${validDemoHost}`,
});

/** @type {import('next').NextConfig} */
const config = {
  transpilePackages: ["@trainingloadai/shared"],
  modularizeImports: {
    // Compile the requested brand icons without traversing the package entry point.
    "@icons-pack/react-simple-icons": {
      transform: "@icons-pack/react-simple-icons/icons/{{member}}.mjs",
    },
  },
  webpack(webpackConfig, { dev, nextRuntime }) {
    if (!dev) {
      // Production image builds start from a clean output directory.
      webpackConfig.cache = false;
      if (nextRuntime === "nodejs") {
        // Scope hoisting peaks during code generation for the large Docs server bundle.
        webpackConfig.optimization.concatenateModules = false;
      }
    }
    return webpackConfig;
  },
  // Allow release verification to use an isolated output directory while a
  // local `next dev` process is still using the default `.next` directory.
  ...(nextDistDir ? { distDir: nextDistDir } : {}),
  // 为自托管 Docker 镜像生成最小运行目录；monorepo 依赖从仓库根追踪。
  output: "standalone",
  outputFileTracingRoot: repoRoot,
  outputFileTracingIncludes: {
    // Keep monorepo runtime resources explicit. The Markdown API resolves files
    // from process.cwd() with dynamic locale/slug segments, which static tracing
    // cannot enumerate reliably without this narrow include.
    "/*": [
      "../../packages/messages/docs/**/*.json",
      "../../packages/shared/**/*",
    ],
    "/api/docs-markdown/\\[lang\\]/\\[\\[\\.\\.\\.slug\\]\\]": [
      "./content/docs/**/*",
    ],
    "/api/search": ["./.generated/search-index/*.json"],
    "/\\[lang\\]/releases": ["./content/releases/cloud.md"],
  },
  poweredByHeader: false,
  // Cap Next.js in-process incremental cache to avoid unbounded RSS growth on
  // memory-constrained hosts.
  cacheMaxMemorySize: 16 * 1024 * 1024,
  // Source maps used only to improve build-time prerender stack traces are
  // too expensive for the memory-constrained production image builder.
  enablePrerenderSourceMaps: false,
  reactStrictMode: true,
  experimental: {
    optimizePackageImports: ["@hugeicons/core-free-icons"],
    // Next defaults to the host CPU count. Production builds run on the same
    // 8 GB self-hosted machine as the live containers, so keep build workers
    // explicitly bounded when the Dockerfile supplies NEXT_BUILD_CPUS.
    cpus:
      Number.isSafeInteger(nextBuildCpus) && nextBuildCpus > 0
        ? nextBuildCpus
        : undefined,
    // Release the compiler processes before collecting page data.
    webpackBuildWorker: true,
    // Do not eagerly require every SSG page/route module at 0-request startup;
    // prerendered docs/blog HTML is served directly from disk while runtime API
    // routes (/api/search, /api/docs-markdown) stay decoupled from the MDX bundle.
    preloadEntriesOnStart: false,
  },
  devIndicators: {
    position: "bottom-right",
  },
  turbopack: {
    root: repoRoot,
  },
  images: {
    // Avoid runtime AVIF encoding (sharp/libaom native arena inflation); WebP
    // provides broad browser support with a much smaller memory footprint.
    formats: ["image/webp"],
    minimumCacheTTL: 2592000,
    localPatterns: [
      { pathname: "/**", search: "" },
      ...[
        "/5k-training-plan/web-*.png",
        "/10k-training-plan/web-*.png",
        "/half-marathon-training-plan/web-*.png",
        "/marathon-training-plan/web-*.png",
        "/css-calculator/web-plan-dark-*.webp",
        "/ftp-calculator/web-pmc.webp",
      ].map((pathname) => ({ pathname, search: PRODUCT_SCREENSHOT_SEARCH })),
    ],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "pbs.twimg.com",
      },
      {
        protocol: "https",
        hostname: "abs.twimg.com",
      },
      {
        protocol: "https",
        hostname: "ui-avatars.com",
      },
      {
        protocol: "https",
        hostname: "www.google.com",
      },
      {
        protocol: "https",
        hostname: "thumbs.trainingload.ai",
      },
      {
        protocol: "https",
        hostname: "thumbs-dev.trainingload.ai",
      },
      {
        protocol: "https",
        hostname: "assets.trainingload.ai",
      },
    ],
  },
  async headers() {
    const legalPageHeaders = [
      {
        key: "Cache-Control",
        value: "public, max-age=0, must-revalidate",
      },
    ];
    const staticAssetHeaders = [
      {
        key: "Cache-Control",
        value: "public, max-age=86400, stale-while-revalidate=604800",
      },
    ];
    const versionedStaticAssetHeaders = [
      {
        key: "Cache-Control",
        value: "public, max-age=31536000, immutable",
      },
    ];
    // Match public static images, SVGs, and font files while explicitly
    // excluding /api/* and Next.js internal /_next/* routes.
    const staticAssetSource =
      "/((?!api/|_next/).*\\.(?:svg|png|jpg|jpeg|webp|avif|gif|ico|woff|woff2))";
    const localizedLegalSources = ["privacy", "terms-and-conditions"].map(
      (page) => ({
        source: `/:lang(en|de|fr|es|pt-BR|it|ko|ja|zh|zh-hant)/${page}`,
        headers: legalPageHeaders,
      }),
    );

    return [
      {
        source: "/(.*)",
        headers: siteSecurityHeaders,
      },
      {
        source: staticAssetSource,
        headers: staticAssetHeaders,
      },
      {
        source: staticAssetSource,
        has: [{ type: "query", key: "v" }],
        headers: versionedStaticAssetHeaders,
      },
      ...["privacy", "terms-and-conditions"].map((page) => ({
        source: `/${page}`,
        headers: legalPageHeaders,
      })),
      ...localizedLegalSources,
    ];
  },
  async redirects() {
    return [
      {
        source: "/docs.mdx",
        destination: "/docs",
        permanent: true,
      },
      {
        source: "/:lang(en|de|fr|es|pt-BR|it|ko|ja|zh|zh-hant)/docs.mdx",
        destination: "/:lang/docs",
        permanent: true,
      },
      {
        source: "/docs/:path*.mdx",
        destination: "/docs/:path*",
        permanent: true,
      },
      {
        source: "/:lang(en|de|fr|es|pt-BR|it|ko|ja|zh|zh-hant)/docs/:path*.mdx",
        destination: "/:lang/docs/:path*",
        permanent: true,
      },
      {
        source: "/docs/:path*.md",
        destination: "/docs/:path*",
        permanent: true,
      },
      {
        source: "/:lang(en|de|fr|es|pt-BR|it|ko|ja|zh|zh-hant)/docs/:path*.md",
        destination: "/:lang/docs/:path*",
        permanent: true,
      },
      {
        source:
          "/:lang(en|de|fr|es|pt-BR|it|ko|ja|zh|zh-hant)/:feature(pmc-fitness-chart|power-curve|power-rankings|custom-zones|cp-ftp-lthr-estimator|effective-vo2max-trend|best-efforts|fitness-fatigue-form)",
        destination: "/:lang/features/:feature",
        permanent: true,
      },
      {
        source:
          "/:feature(pmc-fitness-chart|power-curve|power-rankings|custom-zones|cp-ftp-lthr-estimator|effective-vo2max-trend|best-efforts|fitness-fatigue-form)",
        destination: "/features/:feature",
        permanent: true,
      },
      {
        source:
          "/:lang(en|de|fr|es|pt-BR|it|ko|ja|zh|zh-hant)/docs/metrics/:group(pmc|physiology|pace|heart-rate)",
        destination: "/:lang/docs/metrics",
        permanent: true,
      },
      {
        source: "/docs/metrics/:group(pmc|physiology|pace|heart-rate)",
        destination: "/docs/metrics",
        permanent: true,
      },
    ];
  },
  typescript: {
    // !! WARN !!
    // Dangerously allow production builds to successfully complete even if
    // your project has type errors.
    // !! WARN !!
    ignoreBuildErrors: true,
  },
};

const nextConfig = withNextIntl(withMDX(config));

export default nextConfig;
