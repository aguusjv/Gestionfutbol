# Demo con datos ficticios en un solo contenedor. No sirve para el producto real: la base se pierde al reiniciar.
FROM supabase/gotrue:v2.200.0 AS auth
FROM axllent/mailpit:v1.31.3 AS mail

FROM node:22-trixie-slim AS build
WORKDIR /repo
RUN npm install -g pnpm@10.28.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml* ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN BUILD_STANDALONE=1 pnpm build && cp -r .next/static .next/standalone/.next/static && { [ ! -d public ] || cp -r public .next/standalone/public; }
RUN pnpm exec esbuild scripts/cloud.ts scripts/seed.ts --bundle --platform=node --format=esm --target=node22 --out-extension:.js=.mjs --outdir=/bundle \
  --banner:js="import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"

FROM postgres:17-trixie
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=auth /usr/local/bin/auth /usr/local/bin/auth
COPY --from=auth /usr/local/etc/auth /usr/local/etc/auth
COPY --from=mail /mailpit /usr/local/bin/mailpit
WORKDIR /demo
RUN chown postgres:postgres /demo
USER postgres
ENV PGDATA=/demo/base NODE_ENV=production
COPY --chown=postgres:postgres --from=build /repo/.next/standalone ./app
COPY --chown=postgres:postgres --from=build /bundle ./
COPY --chown=postgres:postgres supabase/migrations ./supabase/migrations
COPY --chown=postgres:postgres supabase/templates ./supabase/templates
RUN node cloud.mjs --prepare
EXPOSE 10000
ENTRYPOINT []
CMD ["node", "cloud.mjs"]
