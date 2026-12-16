# Supply an operator-reviewed Node 22 Debian Bookworm image pinned by digest.
ARG BASE_IMAGE
FROM ${BASE_IMAGE}

ENV PNPM_HOME=/opt/tools
ENV COREPACK_HOME=/opt/corepack
ENV PATH=/opt/tools:${PATH}
RUN corepack enable --install-directory /usr/local/bin \
    && corepack prepare pnpm@10.12.1 --activate \
    && pnpm add --global convex@1.43.0 playwright@1.58.0 \
    && /opt/tools/playwright install-deps chromium firefox webkit \
    && rm -rf /root/.cache /var/lib/apt/lists/*

USER 65534:65534
