import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// CSP restritiva: nada de host externo (fontes são auto-hospedadas).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["pdfjs-dist", "postgres"],
  experimental: { serverActions: { bodySizeLimit: "30mb" } },
  async rewrites() {
    return [{ source: "/login", destination: "/entrar" }];
  },
  async redirects() {
    return [{ source: "/", has: [{ type: "host", value: "app.apoiaseguro.com.br" }], destination: "/app", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
        ],
      },
    ];
  },
};

export default config;
