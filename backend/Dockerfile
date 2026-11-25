# backend/Dockerfile
# Этап 1: Установка зависимостей
FROM node:20 AS deps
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
FROM node:20 AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build
# Ensure python helper scripts are available alongside compiled dist
RUN mkdir -p dist/scripts && cp src/scripts/*.py dist/scripts/ 2>/dev/null || true

# Этап 3: Запуск в продакшене
FROM node:20-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
# Копируем только то, что нужно для запуска
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules ./node_modules
COPY package*.json ./
# Keep network-heavy apt-get after builder artifacts are copied.
# This prevents BuildKit from contending with npm registry downloads in deps stage.
RUN apt-get update \
	&& apt-get install -y --no-install-recommends curl postgresql-client python3 python3-pip \
	&& pip3 install --no-cache-dir --break-system-packages numpy "ortools>=9.9.0,<9.15" \
	&& rm -rf /var/lib/apt/lists/*

EXPOSE 4000
# curl is used by the Coolify healthcheck (GET http://localhost:4000/api/health)
# Run database migrations deploy (safe, non-destructive), then start server
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]