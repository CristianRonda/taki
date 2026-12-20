# Taki en Docker: sirve para probar todo sin instalar nada (modo demo) y para
# correr el servidor en una compu Linux. En Mac/Windows se usa la app normal.
#
#   docker compose -f docker/compose.yml up --build      # modo demo en :7777

# ---- 1. Web (TV, celulares, debug) ----
FROM oven/bun:1 AS web
WORKDIR /src
COPY package.json bun.lock ./
COPY apps/web/package.json apps/web/
COPY packages packages
RUN bun install --frozen-lockfile
COPY apps/web apps/web
RUN cd apps/web && bun run build

# ---- 2. Servidor (Rust) ----
FROM rust:1-bookworm AS server
ARG TAKI_GIT_COMMIT=docker
ENV TAKI_GIT_COMMIT=$TAKI_GIT_COMMIT
WORKDIR /src
COPY Cargo.toml Cargo.lock rustfmt.toml ./
COPY .cargo .cargo
COPY crates crates
COPY packages/protocol packages/protocol
COPY scripts scripts
RUN cargo build --release --locked -p taki-server

# ---- 3. Imagen final (liviana) ----
FROM ubuntu:24.04
# curl lo usan los instaladores del Doctor (yt-dlp, ffmpeg) si no es modo demo.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
COPY --from=server /src/target/release/taki /usr/local/bin/taki
COPY --from=web /src/apps/web/dist /opt/taki/web
ENV TAKI_WEB_DIR=/opt/taki/web \
    TAKI_DATA_DIR=/data \
    TAKI_PORT=7777
VOLUME /data
EXPOSE 7777
HEALTHCHECK --interval=10s --timeout=3s CMD curl -fs http://localhost:7777/api/health || exit 1
CMD ["taki", "serve"]
