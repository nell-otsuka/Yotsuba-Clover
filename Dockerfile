# The app is built once on the build machine. Only the final image is made for each platform.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
LABEL org.opencontainers.image.source=https://github.com/nell-otsuka/Yotsuba-Clover \
      org.opencontainers.image.description="Self-hosted streaming and homeserver management for Jellyfin"
# The Docker CLI is only used for the optional Switch VPN Node button
RUN apk add --no-cache docker-cli
WORKDIR /app
# Slow lookups of services that are not running must not hold up the others (UV_THREADPOOL_SIZE)
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=5175 \
    YOTSUBA_DATA_DIR=/data \
    HOMESERVER_ROOT=/homeserver \
    STORAGE_PATH=/media \
    UV_THREADPOOL_SIZE=16
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 5175
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1
CMD ["node", "dist-server/index.js"]
