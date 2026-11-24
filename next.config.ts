import type { NextConfig } from "next";
const config: NextConfig = {
  poweredByHeader: false,
  distDir: process.env.LEARNING_E2E === "1" ? ".next-test" : ".next",
  outputFileTracingIncludes: {
    "/*": [
      "./content/**/*",
      "./.runtime-assets/manifest.json",
    ],
    "/samples/[[...path]]": [
      "./.runtime/samples/**/*",
    ],
    "/api/experiment-runtime/[[...asset]]": [
      "./.runtime-assets/**/*",
    ],
  },
  outputFileTracingExcludes: {
    "/*": [
      "./.runtime/mail*",
      "./.runtime/local*",
      "./.runtime/setup-token*",
      "./.runtime/content-worker*",
      "./.runtime/neon*",
      "./.runtime/cloud*",
      "./.runtime/search-cloud*",
      "./backups/**/*",
      "./.env*",
      "./work/**/*",
      "./.runtime-assets/duck/**/*",
      "./.runtime-assets/py/**/*",
      "./.runtime-assets-test/**/*",
    ],
  },
};
export default config;
