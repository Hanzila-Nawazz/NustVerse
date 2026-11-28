import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
const config: NextConfig = {
  output: "standalone", outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)), poweredByHeader: false, compress: true, reactStrictMode: true,
  serverExternalPackages: ["pg", "nats", "minio", "ioredis", "swagger-ui-dist"],
  outputFileTracingIncludes: { "/api/v1/docs": ["./node_modules/swagger-ui-dist/*.js", "./node_modules/swagger-ui-dist/*.css"] },
  // Next 15's sender appends array-valued content types, which its compression
  // filter cannot recognize. Set JSON response types before that sender runs.
  async headers() {
    return [{ source: "/api/v1/:path((?!docs$).*)", headers: [{ key: "Content-Type", value: "application/json; charset=utf-8" }] }];
  },
  async rewrites() { return [{ source: "/api/docs", destination: "/api/v1/docs" }]; },
  experimental: { cpus: 1 },
};
export default config;
