import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: false,
  partialPrefetching: false,
  devIndicators: false,
  serverExternalPackages: [
    "pdf-parse",
    "pdfjs-dist",
    "pdfkit",
    "fflate",
    "@noble/ciphers",
    "@noble/hashes",
    "fontkit",
    "linebreak",
    "png-js",
    "docx",
    "nanoid",
    "pptxgenjs",
    "image-size",
    "jszip",
  ],
  outputFileTracingIncludes: {
    "/api/artifacts/**/download": [
      "./node_modules/pdfkit/**/*",
      "./node_modules/fflate/**/*",
      "./node_modules/@noble/**/*",
      "./node_modules/fontkit/**/*",
      "./node_modules/linebreak/**/*",
      "./node_modules/png-js/**/*",
      "./node_modules/docx/**/*",
      "./node_modules/nanoid/**/*",
      "./node_modules/pptxgenjs/**/*",
      "./node_modules/image-size/**/*",
      "./node_modules/jszip/**/*",
    ],
    "/api/conversations/**/export": [
      "./node_modules/pdfkit/**/*",
      "./node_modules/fflate/**/*",
      "./node_modules/@noble/**/*",
      "./node_modules/fontkit/**/*",
      "./node_modules/linebreak/**/*",
      "./node_modules/png-js/**/*",
      "./node_modules/docx/**/*",
      "./node_modules/nanoid/**/*",
    ],
  },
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
