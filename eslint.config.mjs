import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const config = [
  ...next,
  ...typescript,
  { ignores: [".next/**", "node_modules/**", "coverage/**", "playwright-report/**", "test-results/**"] },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/db.ts", "src/modules/identity/admin.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [
          { name: "postgres", message: "Usá withContext de @/lib/db: sin contexto no hay aislamiento." },
          { name: "@supabase/supabase-js", message: "La clave secreta sólo se usa en modules/identity/admin.ts." },
        ],
      }],
    },
  },
];

export default config;
