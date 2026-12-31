# Tarang Instagram Downloader service for Railway (Node 24 + yt-dlp + ffmpeg)
FROM node:24-slim

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      python3 python3-pip ffmpeg ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && pip3 install --no-cache-dir --break-system-packages -U yt-dlp

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY next.config.mjs tsconfig.json eslint.config.mjs ./
COPY public ./public
COPY server ./server
COPY src ./src

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080
ENV YT_DLP_PATH=/usr/local/bin/yt-dlp
ENV FFMPEG_PATH=/usr/bin/ffmpeg
ENV FFPROBE_PATH=/usr/bin/ffprobe
ENV YT_PREWARM=0
ENV IG_ALLOW_TRANSCODE=1

RUN npm run build

EXPOSE 8080

CMD ["sh", "-c", "HOST=0.0.0.0 PORT=${PORT:-8080} NODE_ENV=production node server/node.ts"]
