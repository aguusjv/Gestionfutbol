import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // Los enlaces de invitación llevan un token en la ruta: nunca enviarlo como referrer.
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Sólo para la imagen de la demo (demo/Dockerfile).
  output: process.env.BUILD_STANDALONE ? "standalone" : undefined,
  // Legajos de hasta 4 MB más el resto del formulario.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  headers: async () => [{ source: "/(.*)", headers: securityHeaders }],
};

export default config;
