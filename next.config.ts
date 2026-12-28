import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // Los enlaces de invitación llevan un token en la ruta: nunca enviarlo como referrer.
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

// Detrás de un reenvío de puertos el origen del navegador no coincide con el del servidor. Sólo lo define la demo.
const allowedOrigins = process.env.DEMO_ORIGINS?.split(",");

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Legajos de hasta 4 MB más el resto del formulario.
  experimental: { serverActions: { bodySizeLimit: "5mb", allowedOrigins } },
  headers: async () => [{ source: "/(.*)", headers: securityHeaders }],
};

export default config;
