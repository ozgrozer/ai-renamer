# ai-renamer with ffmpeg, so videos and audio files work too
#   docker build -t ai-renamer .
#   docker run --rm -it -v "$PWD:/files" -v ai-renamer:/root/.ai-renamer ai-renamer /files
FROM node:24-alpine

# tini passes Ctrl+C and docker stop to node, which runs as process 1
RUN apk add --no-cache ffmpeg tini

WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN corepack enable \
  && corepack prepare pnpm@10.11.0 --activate \
  && pnpm install --prod --frozen-lockfile \
  && pnpm store prune
COPY src ./src

# Ollama on the computer that runs Docker. On Linux, run the container
# with --add-host=host.docker.internal:host-gateway
ENV OLLAMA_HOST=http://host.docker.internal:11434

# The saved settings and the logs --undo reads are in /root/.ai-renamer,
# keep them in a volume. The files to rename are mounted in /files
WORKDIR /files
ENTRYPOINT ["tini", "--", "node", "/app/src/index.js"]
