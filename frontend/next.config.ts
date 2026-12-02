import type { NextConfig } from "next";

// The browser only ever talks to this origin; /api and /uploads are proxied to the FastAPI backend.
// In production Nginx routes /api directly to the backend as well — the rewrite keeps dev/preview identical.
const BACKEND = process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const config: NextConfig = {
  output: "standalone",
  // Dev-only: allow the sandbox preview host to load dev assets (ignored by `next start`).
  allowedDevOrigins: ["*.e2b.app"],
  poweredByHeader: false,
  reactStrictMode: true,
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/api/:path*", destination: `${BACKEND}/api/:path*` },
        { source: "/uploads/:path*", destination: `${BACKEND}/uploads/:path*` },
        { source: "/health", destination: `${BACKEND}/health` },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default config;
