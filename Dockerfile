FROM node:24-bookworm-slim AS tools
ARG YTDLP_VERSION=2026.12.6
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git ffmpeg python3-venv espeak-ng zbar-tools fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/media \
    && /opt/media/bin/pip install --no-cache-dir "yt-dlp[default]==${YTDLP_VERSION}" \
    && git config --system url."https://github.com/".insteadOf ssh://git@github.com/
ENV PATH="/opt/media/bin:${PATH}"
WORKDIR /app
RUN mkdir -p /app/state && chown -R node:node /app
USER node

FROM tools AS runtime
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=node:node . .
ENV BOT_STATE_DIR=/app/state
CMD ["node","index.js"]
