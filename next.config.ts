import type { NextConfig } from "next";

// One build time for the whole build: `next build` loads this config again in
// its server / client build workers, and a fresh `new Date()` in each gave the
// server and browser bundles different times → the admin footer text did not
// match on hydration (React #418). Workers inherit the parent's env.
if (process.env.VERCEL && !process.env.ANVI_BUILD_TIME) {
  process.env.ANVI_BUILD_TIME = new Date().toISOString();
}

const nextConfig: NextConfig = {
  /** Admin footer build line: short commit + build time (Vercel sets the SHA; locally both stay empty → «dev»). */
  env: {
    NEXT_PUBLIC_BUILD_SHA: (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7),
    NEXT_PUBLIC_BUILD_TIME: process.env.ANVI_BUILD_TIME ?? "",
  },
  poweredByHeader: false,
  /**
   * Vercel's 8 GB build machine ran out of memory on 2026-12-14: webpack kept and
   * restored a 2 GB disk cache, most of it in memory. Production builds go without
   * it. A custom `webpack` switches the build worker off, so it is asked for by name
   * (server, edge and browser bundles each in a process of their own).
   */
  experimental: { webpackBuildWorker: true },
  webpack: (config, { dev }) => {
    if (!dev) config.cache = false;
    return config;
  },
  /** Baseline hardening for every response (no global CSP: inline scripts/styles in use). */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      // Asked for from our other site when a browser's connection to its own is dead (`chunkRescue`).
      // `*` lets a page read only the answer without cookies: the public one.
      ...["mug", "notebook", "pen"].map((kind) => ({
        source: `/api/${kind}-products`,
        headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
      })),
    ];
  },
  allowedDevOrigins:["192.168.100.246", "192.168.0.42", "localhost"],
  /** Prisma delegates expose `*.fields` for schema introspection; webpack bundling can omit it and break readiness checks. */
  /** Native canvas used by pdf.js to rasterise PDF artwork for sheet-product layouts. */
  /** HEIC photos for the photo lab: the decoder loads its wasm bundle at runtime. */
  serverExternalPackages: ["@prisma/client", "@napi-rs/canvas", "heic-decode", "libheif-js"],
  /** Import documents: pdf.js is loaded at runtime (not bundled) to read supplier PDFs; ship its Node build with those routes. */
  outputFileTracingIncludes: {
    "/api/admin/imports/**": ["./node_modules/pdfjs-dist/legacy/build/**"],
    /** PDF artwork → PNG (`pdfArtworkToPng`, pdf.js loaded at runtime): sheet layouts and library previews. */
    "/api/workshop-board/sheet-product-layout": ["./node_modules/pdfjs-dist/legacy/build/**"],
    /** PDF artwork of «Для остатков» on canvas is rendered before its edges are mirrored. */
    "/api/workshop-board/layout-pdf": ["./node_modules/pdfjs-dist/legacy/build/**"],
    "/api/admin/library/**": ["./node_modules/pdfjs-dist/legacy/build/**"],
    "/api/admin/photo-lab/**": ["./node_modules/heic-decode/**", "./node_modules/libheif-js/libheif-wasm/**", "./node_modules/libheif-js/*.js*"],
    /** Costing report PDF reads its fonts from disk at runtime. */
    "/api/admin/imports/[id]/report": ["./public/fonts/**"],
    /** Storefront link-preview images (`opengraph-image`): Noto Sans + the logo, read from disk. */
    "/opengraph-image*": ["./public/fonts/NotoSans-*.ttf", "./public/logo.png"],
    "/shop/opengraph-image*": ["./public/fonts/NotoSans-*.ttf", "./public/logo.png"],
    "/shop/**/opengraph-image*": ["./public/fonts/NotoSans-*.ttf", "./public/logo.png"],
  },
};

export default nextConfig;
