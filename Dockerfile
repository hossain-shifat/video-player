# FLUX — one image: Express API + built web app + FFmpeg. Works on Ubuntu, CasaOS and any Docker host.
# ── 1) build the web app ───────────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim AS web
WORKDIR /build/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# ── 2) runtime ─────────────────────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg tini ca-certificates openssl \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PORT=5000 \
    FLUX_PREBUILT=1 \
    HLS_TEMP_DIR=/app/temp/hls
WORKDIR /app/server
# dependencies first (cached until package files change); postinstall generates the Prisma client from the schema
COPY server/package.json server/package-lock.json server/prisma.config.ts ./
COPY server/prisma ./prisma
COPY server/scripts/generate-client.js ./scripts/generate-client.js
RUN npm ci --omit=dev --no-audit --no-fund
COPY server/ ./
COPY --from=web /build/web/dist /app/web/dist
COPY docker-entrypoint.sh /usr/local/bin/flux-entrypoint
RUN chmod +x /usr/local/bin/flux-entrypoint && mkdir -p /app/server/data /app/temp/hls && chown -R node:node /app
USER node
VOLUME ["/app/server/data", "/app/temp"]
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "flux-entrypoint"]
