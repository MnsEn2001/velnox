# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS toolchain
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY services/api/package.json ./services/api/
COPY packages/business-core/package.json ./packages/business-core/

FROM toolchain AS build
RUN pnpm --filter @velnox/api... --filter velnox install --frozen-lockfile
COPY services/api/tsconfig.json services/api/tsconfig.build.json services/api/build-runtime.mjs ./services/api/
COPY services/api/src ./services/api/src
COPY packages/business-core/src ./packages/business-core/src
RUN pnpm --filter @velnox/api build

FROM toolchain AS production-deps
RUN pnpm --filter @velnox/api... install --prod --frozen-lockfile

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production APP_ENV=staging PORT=8080 API_LISTEN_LOOPBACK=0 AUTH_ISSUER_RATE_LIMIT=1 AUTH_ISSUER_ONLY=1
WORKDIR /app/services/api
COPY --from=production-deps /app/node_modules /app/node_modules
COPY --from=production-deps /app/services/api/node_modules ./node_modules
COPY --from=production-deps /app/services/api/package.json ./package.json
COPY --from=build /app/services/api/dist ./dist
# Compiled Nest resolves business-core through dist/node_modules, not workspace TypeScript.
RUN rm -f node_modules/@velnox/business-core && node --input-type=module -e 'await import("argon2"); await import("./dist/packages/business-core/src/index.js")'
USER node
EXPOSE 8080
CMD ["node", "dist/services/api/src/main.js"]
