import type { NextConfig } from "next";
const prod = process.env.NODE_ENV === "production";
const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  serverExternalPackages: [
    "@electric-sql/pglite",
    "pg",
    "sharp",
    "@supabase/supabase-js",
  ],
  outputFileTracingIncludes: {
    "/api/*": ["./supabase/migrations/*.sql", "./demo/*.webp"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Permissions-Policy",
            value: "geolocation=(), camera=(), microphone=()",
          },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'" +
              (prod ? "" : " 'unsafe-eval'") +
              "; connect-src 'self'" +
              (prod ? "" : " ws:"),
          },
        ],
      },
    ];
  },
};
export default config;
