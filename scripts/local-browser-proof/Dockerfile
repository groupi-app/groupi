FROM mcr.microsoft.com/playwright:v1.58.0-noble@sha256:35c7d48b4ccaf3aca5018f5f1bf7f50c7da7d61d176c530741f4f2e9ca336c34
WORKDIR /source
COPY . .
ENV COREPACK_HOME=/opt/corepack \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_BASE_URL=http://localhost:3000 \
    NEXT_PUBLIC_CONVEX_URL=http://localhost:3210 \
    NEXT_PUBLIC_CONVEX_SITE_URL=http://localhost:3211
# Install root tooling and the complete web and backend dependency closures.
RUN corepack enable && pnpm --filter groupi --filter @groupi/web... --filter @groupi/convex... install --frozen-lockfile
RUN pnpm --dir packages/web generate:tokens && pnpm --dir packages/web generate:changelog \
    && GROUPI_PROOF_SOURCE_MAPS=1 BETTER_AUTH_SECRET=build-placeholder-only pnpm --dir packages/web exec next build \
    && chown -R pwuser:pwuser /source/packages/web
# Keep native image handling in the real build and backend tests. The
# network-isolated Convex runner cannot install native dependencies.
COPY scripts/local-browser-proof/offline-images.mjs convex/bugReports/images.ts
USER pwuser
RUN test -r /source/package.json && test -r /source/convex/convex.config.ts
