# backend/Dockerfile
# Этап 1: Установка зависимостей
# Node 20 is end-of-life (2026-04-30) and no longer receives security patches.
# Node 22 is a supported Maintenance LTS line. bookworm matches the OS the
# previous node:20 images used, so apt packages (python, postgres client) stay put.
FROM node:22-bookworm AS deps
ENV npm_config_fetch_retries=5 \
	npm_config_fetch_retry_mintimeout=20000 \
	npm_config_fetch_retry_maxtimeout=120000 \
	npm_config_fetch_timeout=600000 \
	npm_config_prefer_offline=true \
	npm_config_progress=false \
	npm_config_audit=false \
	npm_config_fund=false
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma/
# SheetJS ships fixed releases only from its own CDN, not npm; the tarball is vendored
# so the build does not depend on another external host.
COPY vendor ./vendor/
RUN --mount=type=cache,target=/root/.npm \
	--mount=type=cache,target=/root/.cache \
	set -eux; \
	npm pkg delete scripts.postinstall; \
	heartbeat() { while true; do echo "[docker] backend npm ci is still running..."; sleep 20; done; }; \
	for attempt in 1 2 3; do \
		heartbeat & heartbeat_pid=$!; \
		if npm ci --prefer-offline; then \
			status=0; \
		else \
			status=$?; \
		fi; \
		kill "$heartbeat_pid" || true; \
		wait "$heartbeat_pid" 2>/dev/null || true; \
		if [ "$status" -eq 0 ]; then \
			exit 0; \
		fi; \
		echo "npm ci failed on attempt ${attempt}; retrying after backoff..."; \
		rm -rf node_modules; \
		if [ "$attempt" -eq 3 ]; then \
			exit "$status"; \
		fi; \
		sleep $((attempt * 15)); \
	done

# Этап 2: Сборка приложения
FROM node:22-bookworm AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build
# Ensure python helper scripts are available alongside compiled dist
RUN mkdir -p dist/scripts && cp src/scripts/*.py dist/scripts/ 2>/dev/null || true

# Этап 3: Запуск в продакшене
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
# Копируем только то, что нужно для запуска
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules ./node_modules
COPY package*.json ./
# Keep network-heavy apt-get after builder artifacts are copied.
# This prevents BuildKit from contending with npm registry downloads in deps stage.
# upgrade applies Debian security patches on top of the base image snapshot.
# This must run before `prisma generate` below: the slim base has no OpenSSL,
# and with binaryTargets = ["native"] Prisma would otherwise pick the
# openssl-1.1.x engine, which cannot load on bookworm's OpenSSL 3.
RUN apt-get update \
	&& DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
	&& apt-get install -y --no-install-recommends curl openssl postgresql-client python3 python3-pip \
	&& rm -rf /var/lib/apt/lists/*
# The previous image copied the full install, including Vite's esbuild 0.21.5.
# That binary is compiled with Go 1.20.12, which is the stdlib Coolify reports
# (CVE-2023-45288, CVE-2024-24790, CVE-2025-68121, and the rest of that set).
# tsx pulls a second esbuild (0.25.x) that is also short of the current Go patches.
# The API process is plain Node and does not execute esbuild. Keep production
# dependencies only (prisma stays, it runs `migrate deploy`), regenerate the
# client in case prune drops generated engine files, and refuse to ship esbuild.
RUN npm prune --omit=dev \
	&& npx prisma generate \
	&& ls node_modules/.prisma/client | grep -q 'debian-openssl-3.0.x' \
	|| { echo "Prisma query engine for debian-openssl-3.0.x is missing"; exit 1; }
RUN leftovers="$(find node_modules -type f -name esbuild -print)"; \
	if [ -n "$leftovers" ]; then \
		echo "Go esbuild binaries must not ship in the runtime image:"; \
		printf '%s\n' "$leftovers"; \
		exit 1; \
	fi
# Python solver deps in their own layer: a flaky PyPI connection on the build
# server (seen as "from versions: none") then retries without redoing apt, and
# a successful layer is reused by later builds.
RUN pip3 install --no-cache-dir --break-system-packages \
	--retries 10 --timeout 60 \
	numpy "ortools>=9.9.0,<9.15"

EXPOSE 4000
# curl is used by the Coolify healthcheck (GET http://localhost:4000/api/health)
# Run database migrations deploy (safe, non-destructive), then start server
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]