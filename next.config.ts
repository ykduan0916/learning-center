import type { NextConfig } from "next";
const config: NextConfig = {
  poweredByHeader: false,
  distDir: process.env.LEARNING_E2E === "1" ? ".next-test" : ".next",
  outputFileTracingExcludes: {
    "/*": [
      "./.runtime/**/*",
      "./backups/**/*",
      "./.env*",
      "./work/**/*",
      "./.runtime-assets/**/*",
      "./.runtime-assets-test/**/*",
    ],
  },
};
export default config;
