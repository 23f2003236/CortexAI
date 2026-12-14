import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: false,
  partialPrefetching: false,
  devIndicators: false,
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "pdfkit", "docx", "pptxgenjs"],
  outputFileTracingExcludes: {
    "*": [".data/**", ".git/**", "scripts/**"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
