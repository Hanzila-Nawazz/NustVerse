import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // A self-contained server bundle keeps the container image small.
  output: "standalone",
  reactStrictMode: true,
  // Pages that read the address are streamed, which put their title and description in the body.
  // Every client now gets them in the head, where search engines and link previews look.
  htmlLimitedBots: /.*/,
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),
  // The API origin is configured per environment. Keeping it in one place makes
  // the switch from local Kong to the deployed gateway a one-line change.
  env: {
    NEXT_PUBLIC_API_BASE_URL:
      process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8000/api/v1",
  },
};

export default config;
